import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Answer, CaseEntry, CaseSession, Engine, Intake } from "@/types/case";
import { resolveIntensity } from "@/types/case";
import { partSelection, type CourtAdapter } from "../ai/adapter";
import { MockCourtAdapter } from "../ai/mock-adapter";
import { CodexAdapter } from "../ai/codex-adapter";
import { CaseError } from "../case-error";
import { adjustTrust, answeredCount, canAskFollowUp, retrialQueue } from "../session";

export { CaseError };
type CodexFactory = (dir: string, progress?: (message: string) => void, signal?: AbortSignal) => CourtAdapter;
export class CaseStore {
  constructor(private root = path.join(process.cwd(), ".data", "cases"), private mock: CourtAdapter = new MockCourtAdapter(),
    private codex: CodexFactory = (dir, progress, signal) => new CodexAdapter(dir, undefined, progress, signal)) {}
  private filename(id: string) {
    if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(id)) throw new CaseError("사건을 찾지 못했습니다.", 404);
    return path.join(this.root, `${id}.json`);
  }
  private readPublicCase(id: string): CaseSession | undefined {
    try {
      const s: CaseSession = JSON.parse(readFileSync(this.filename(id), "utf8"));
      if ("demoVariant" in s.intake) return undefined;
      s.id = id;
      s.engine ??= "mock";
      const intake = s.intake as Intake & { scope?: string };
      intake.scopes ??= [!intake.scope || intake.scope === "all" ? "." : intake.scope];
      intake.intensity = resolveIntensity(intake);
      delete intake.scope;
      for (const t of s.turns) {
        t.attempts ??= [{ text: t.text, evidenceId: t.evidenceId, verdict: t.verdict }];
        t.resolved ??= true;
      }
      return s;
    }
    catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new CaseError("사건을 찾지 못했습니다.", 404);
      throw e;
    }
  }
  get(id: string): CaseSession {
    const s = this.readPublicCase(id);
    if (!s) throw new CaseError("사건을 찾지 못했습니다.", 404);
    return s;
  }
  list(): CaseEntry[] {
    mkdirSync(this.root, { recursive: true });
    return readdirSync(this.root).filter(name => name.endsWith(".json")).flatMap((name): CaseEntry[] => {
      const s = this.readPublicCase(name.slice(0, -5));
      if (!s) return [];
      const answered = answeredCount(s), total = s.file.questions.length;
      const resumeAt = answered === total ? "verdict" : answered ? "court" : "briefing";
      return [{ id: s.id, engine: s.engine, title: s.file.title, createdAt: s.createdAt, answered, total, resumeAt, mode: s.intake.mode, intensity: resolveIntensity(s.intake), ...(s.intake.githubRepo ? { githubRepo: s.intake.githubRepo } : {}) }];
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  private save(s: CaseSession) {
    mkdirSync(this.root, { recursive: true });
    const file = path.join(this.root, `${s.id}.json`);
    const tmp = `${file}.${randomUUID()}.tmp`;
    writeFileSync(tmp, JSON.stringify(s, null, 2), { flag: "wx" });
    renameSync(tmp, file);
    return s;
  }
  delete(id: string) {
    this.get(id);
    try { unlinkSync(this.filename(id)); }
    catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") throw new CaseError("사건을 찾지 못했습니다.", 404); throw e; }
  }
  private adapter(engine: Engine, intake: Intake, progress?: (message: string) => void, signal?: AbortSignal) {
    return engine === "codex" ? this.codex(intake.projectPath, progress, signal) : this.mock;
  }
  async create(intake: Intake, engine: Engine = "mock", progress?: (message: string) => void, signal?: AbortSignal) {
    if (intake.partScope && engine === "mock") throw new CaseError("담당 문서를 사용하려면 데모 대신 프로젝트 분석을 시작하세요.");
    const file = await this.adapter(engine, intake, progress, signal).prepare(intake);
    signal?.throwIfAborted();
    return this.save({ id: randomUUID(), engine, createdAt: new Date().toISOString(), intake, file, trust: 60, turns: [], retrials: [] });
  }
  async turn(id: string, answer: Answer) {
    const s = this.get(id);
    const index = answeredCount(s), pending = s.turns[index], attempts = pending?.attempts ?? [];
    const q = s.file.questions[index];
    if (!q || q.id !== answer.questionId) throw new CaseError("이미 처리된 심문입니다. 새로고침해 주세요.", 409);
    if ((pending || q.interactionType === "chat") && !answer.text.trim()) throw new CaseError("답변을 입력해 주세요.");
    if ((answer.evidenceId !== undefined || (!pending && q.interactionType === "present_evidence")) &&
      !s.file.evidence.some(e => e.id === answer.evidenceId)) throw new CaseError("기록에서 증거를 선택해 주세요.");
    const intensity = resolveIntensity(s.intake);
    const verdict = await this.adapter(s.engine, s.intake).evaluate(q, answer, { mode: s.intake.mode, intensity, selection: partSelection(s.intake), evidence: s.file.evidence, attempts });
    if ((this.get(id).turns[index]?.attempts.length ?? 0) !== attempts.length) throw new CaseError("다른 창에서 답변이 제출되었습니다.", 409);
    const resolved = verdict.ruling !== "PRESS" || !canAskFollowUp(attempts);
    if (resolved) { delete verdict.followUpQuestion; s.trust = adjustTrust(s.trust, verdict.ruling, intensity); }
    s.turns[index] = { ...answer, verdict, resolved, attempts: [...attempts, { text: answer.text, evidenceId: answer.evidenceId, verdict }] };
    return this.save(s);
  }
  async retrial(id: string, questionId: string, text: string) {
    const s = this.get(id);
    if (retrialQueue(s)[0]?.questionId !== questionId) throw new CaseError("재심 대상이 아닙니다.", 409);
    if (!text.trim()) throw new CaseError("핵심 설명을 한 문장으로 입력하세요.");
    const q = s.file.questions.find(q => q.id === questionId)!;
    const passed = await this.adapter(s.engine, s.intake).reconsider(q, text, { mode: s.intake.mode, intensity: resolveIntensity(s.intake), selection: partSelection(s.intake), evidence: s.file.evidence,
      attempts: s.turns.find(t => t.questionId === questionId)!.attempts });
    if (this.get(id).retrials.length !== s.retrials.length) throw new CaseError("이미 처리된 재심입니다.", 409);
    s.retrials.push({ questionId, text, passed });
    return this.save(s);
  }
}
export const caseStore = new CaseStore();
