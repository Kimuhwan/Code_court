import { createReadStream } from "node:fs";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import type { Answer, CaseFile, Evidence, Intake, Intensity, InterviewQuestion, Mode, TurnVerdict } from "@/types/case";
import { resolveIntensity } from "@/types/case";
import { CaseError } from "../case-error";
import { canAskFollowUp } from "../session";
import { scanWorkspace, selectedFiles, treeSummary, workspaceFileReferences } from "../workspace/scanner";
import { extractGitDiff } from "../workspace/git-diff";
import { partSelection, type CourtAdapter, type EvaluationContext, type PartSelection } from "./adapter";
import { progressFromLine, runCodex, type CodexTransport } from "./codex-transport";
import { schemas, conforms, type Task } from "./prompts/schemas";
import { prompt } from "./prompts/templates";

type PreparedFile = Omit<CaseFile, "questions"> & { questions: (InterviewQuestion & { focusLine: number })[] };
type ScopeFinding = { questionId: string; evidenceId: string; relevant: boolean; scopeQuote: string; evidenceQuote: string; reason: string };
type Outputs = { prepare: PreparedFile; reviewScope: { findings: ScopeFinding[] }; evaluate: TurnVerdict; evaluateFinal: TurnVerdict; reconsider: { passed: boolean; feedback: string } };
const invalid = () => new CaseError("Codex가 유효한 사건 기록을 반환하지 않았습니다.", 502);
function scopeFailure(reason: string, selection: PartSelection, scan: Awaited<ReturnType<typeof scanWorkspace>>, selected: Set<string>) {
  const lines = [reason, `프로젝트: ${scan.projectPath}`, `선택 폴더: ${selection.scopes.join(", ")}`];
  const pathKey = (file: string) => process.platform === "win32" ? file.toLowerCase() : file;
  const named = new Map<string, string>();
  for (const reference of workspaceFileReferences(selection.partScope)) {
    const portable = reference.replaceAll("\\", "/");
    const key = portable.includes("/")
      ? "./" + path.relative(scan.projectPath, path.resolve(scan.projectPath, portable)).split(path.sep).join("/") : portable;
    named.set(pathKey(key), reference);
  }
  if (named.size) {
    const inside: string[] = [], outside: string[] = [], missing = new Map(named);
    for (const file of scan.files) {
      const name = pathKey(path.posix.basename(file)), relative = pathKey("./" + file);
      if (!named.has(name) && !named.has(relative)) continue;
      (selected.has(file) ? inside : outside).push(file);
      missing.delete(name);
      missing.delete(relative);
    }
    if (inside.length) lines.push(`선택 폴더 안: ${inside.join(", ")}`);
    if (outside.length) lines.push(`선택 폴더 밖: ${outside.join(", ")}`);
    if (missing.size) lines.push(`프로젝트 스캔에서 찾지 못함: ${[...missing.values()].join(", ")}`);
  }
  lines.push("담당 문서에 적은 책임과 파일이 맞는지 확인하고 해당 파일이 있는 프로젝트와 폴더를 선택하세요.");
  return new CaseError(lines.join("\n"), 422);
}

async function verifiedExcerpt(e: Evidence, root: string, allowed: Set<string>, diff: string) {
  e.file = e.file.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!allowed.has(e.file) || e.line < 1 || !e.excerpt.trim() || (e.kind === "diff" && !diff)) return;
  const name = path.join(root, e.file);
  if (await realpath(name) !== name) return;
  const source = createReadStream(name, { encoding: "utf8" });
  const lines = createInterface({ input: source, crlfDelay: Infinity });
  const excerpt = e.excerpt.replace(/\r\n/g, "\n").split("\n");
  if (excerpt.at(-1) === "") excerpt.pop();
  try {
    let number = 0, matched = 0;
    for await (const line of lines) {
      if (++number < e.line) continue;
      if (line !== excerpt[matched]) return;
      if (++matched === excerpt.length) return excerpt;
    }
  } finally { lines.close(); source.destroy(); }
}
function citedQuestion(q: PreparedFile["questions"][number], e: Evidence, excerpt: string[]) {
  const line = excerpt[q.focusLine - e.line];
  if (line === undefined) return false;
  if (q.interactionType === "present_evidence") {
    const filename = path.posix.basename(e.file).toLowerCase();
    return ![q.prompt, q.hint].some(text => text.toLowerCase().includes(filename));
  }
  const identifiers = path.extname(e.file) === ".rb"
    ? /[$_\p{ID_Start}][$_\p{ID_Continue}]*[?!]?/gu : /[$_\p{ID_Start}][$_\p{ID_Continue}]*/gu;
  if (e.kind !== "code" || !e.symbol || !line.match(identifiers)?.includes(e.symbol) ||
    !q.prompt.match(identifiers)?.includes(e.symbol)) return false;
  q.prompt = `${e.file}:${q.focusLine} · ${q.prompt}`;
  return true;
}
async function checkExhibits(file: PreparedFile, root: string, allowed: Set<string>, diff: string, scoped: boolean) {
  const { questions, evidence } = file;
  const ids = new Set(evidence.map(e => e.id));
  if (ids.size !== evidence.length || ids.has("") || questions.length > 6 || questions.some(q => !q.id) ||
    new Set(questions.map(q => q.id)).size !== questions.length) throw invalid();
  if (!scoped && (questions.length < 5 || new Set(questions.map(q => q.axis)).size !== 4 ||
    !questions.some(q => q.interactionType === "chat") || !questions.some(q => q.interactionType === "present_evidence"))) throw invalid();
  const grounded = new Set<string>();
  for (const e of evidence) {
    const excerpt = await verifiedExcerpt(e, root, allowed, diff);
    if (!excerpt) {
      if (!scoped) throw invalid();
      continue;
    }
    for (const q of questions.filter(q => q.evidenceId === e.id)) {
      if (citedQuestion(q, e, excerpt)) grounded.add(q.id);
    }
  }
  if (!scoped && grounded.size !== questions.length) throw invalid();
  return questions.filter(q => grounded.has(q.id));
}
export class CodexAdapter implements CourtAdapter {
  constructor(private directory: string, private transport: CodexTransport = runCodex,
    private onProgress?: (message: string) => void, private signal?: AbortSignal) {}
  private async invoke<T extends Task>(task: T, stdin: string): Promise<Outputs[T]> {
    const temp = await mkdtemp(path.join(os.tmpdir(), "code-court-codex-"));
    try {
      const schema = path.join(temp, "schema.json"), output = path.join(temp, "output.json");
      await writeFile(schema, JSON.stringify(schemas[task]));
      await this.transport({
        args: ["exec", "-s", "read-only", "-C", this.directory, "--skip-git-repo-check", "--ephemeral", "--output-schema", schema, "-o", output, "--json", "-"],
        stdin, signal: this.signal, onLine: line => {
          const message = progressFromLine(line);
          if (message) this.onProgress?.(message);
        },
      });
      let result: unknown;
      try { result = JSON.parse(await readFile(output, "utf8")); } catch { throw invalid(); }
      if (!conforms(schemas[task], result)) throw invalid();
      return result as Outputs[T];
    } finally { await rm(temp, { recursive: true, force: true }); }
  }
  private async reviewScope(selection: PartSelection, mode: Mode, intensity: Intensity, questions: InterviewQuestion[], evidence: Evidence[], verdict?: TurnVerdict) {
    const items = questions.map(question => {
      const exhibit = evidence.find(e => e.id === question.evidenceId);
      if (!exhibit) throw invalid();
      return { question, evidence: exhibit, verdict };
    });
    const { findings } = await this.invoke("reviewScope", prompt("reviewScope", mode, intensity, { items }, selection));
    if (findings.length !== items.length) throw invalid();
    const approved = new Set<string>();
    for (const { question, evidence } of items) {
      const finding = findings.find(f => f.questionId === question.id && f.evidenceId === evidence.id);
      if (!finding || !finding.reason.trim()) throw invalid();
      if (!finding.relevant) continue;
      if (!finding.scopeQuote.trim() || !selection.partScope.includes(finding.scopeQuote) ||
        !finding.evidenceQuote.trim() || !evidence.excerpt.includes(finding.evidenceQuote)) throw invalid();
      approved.add(question.id);
    }
    return approved;
  }
  async prepare(intake: Intake) {
    this.onProgress?.("법원 서기가 분석할 폴더를 확인하고 있습니다.");
    const scan = await scanWorkspace(this.directory), files = selectedFiles(scan, intake.scopes);
    const diff = intake.includeDiff ? await extractGitDiff(scan.projectPath, intake.scopes) : "";
    const selection = partSelection(intake), intensity = resolveIntensity(intake);
    const file = await this.invoke("prepare", prompt("prepare", intake.mode, intensity, { scopes: intake.scopes, spec: intake.spec, tree: treeSummary(files), diff }, selection));
    let questions = await checkExhibits(file, scan.projectPath, files, diff, !!selection);
    let evidence = file.evidence;
    if (selection) {
      if (!questions.length) throw scopeFailure(file.questions.length
        ? "제안된 질문 중 선택한 폴더의 원본 코드와 대조해 확인할 수 있는 인용이 없습니다."
        : "Codex가 담당 문서에 대해 제안한 질문이 없습니다.", selection, scan, files);
      this.onProgress?.("각 질문이 담당 문서와 인용 증거에 맞는지 검토하고 있습니다.");
      const approved = await this.reviewScope(selection, intake.mode, intensity, questions, evidence);
      if (!approved.size) throw scopeFailure("인용은 확인했지만 담당 범위 검토에서 모든 질문이 제외되었습니다.", selection, scan, files);
      questions = questions.filter(q => approved.has(q.id));
      evidence = evidence.filter(e => questions.some(q => q.evidenceId === e.id));
    }
    return { ...file, evidence, questions: questions.map(({ focusLine: _validatedLine, ...question }) => question) };
  }
  async evaluate(question: InterviewQuestion, answer: Answer, context?: EvaluationContext) {
    const mode = context?.mode ?? "mentor", intensity = resolveIntensity(context ?? { mode });
    const { selection, ...hearing } = context ?? {};
    const task = canAskFollowUp(context?.attempts ?? []) ? "evaluate" : "evaluateFinal";
    const verdict = await this.invoke(task, prompt(task, mode, intensity, { question, answer, context: context && hearing }, selection));
    if (task === "evaluate" && verdict.ruling === "PRESS" && !verdict.followUpQuestion?.trim()) throw invalid();
    if (verdict.citedEvidenceId !== question.evidenceId) throw invalid();
    if (verdict.ruling !== "PRESS") delete verdict.followUpQuestion;
    if (mode === "mentor" && intensity === "gentle" && !verdict.assistantExplanation?.trim()) throw invalid();
    if (!verdict.assistantExplanation || mode === "interview" || intensity === "strict") delete verdict.assistantExplanation;
    if (selection && context) {
      const approved = await this.reviewScope(selection, mode, intensity, [question], context.evidence, verdict);
      if (!approved.size) throw new CaseError("담당 문서나 인용 증거에서 벗어난 판정이어서 답변을 저장하지 않았습니다.", 422);
    }
    return verdict;
  }
  async reconsider(question: InterviewQuestion, explanation: string, context?: EvaluationContext) {
    const mode = context?.mode ?? "mentor";
    const { selection, ...hearing } = context ?? {};
    return (await this.invoke("reconsider", prompt("reconsider", mode, resolveIntensity(context ?? { mode }), { question, explanation, context: context && hearing }, selection))).passed;
  }
}
