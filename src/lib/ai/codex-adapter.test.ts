import { test } from "node:test";
import assert from "node:assert/strict";
import { access, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { CodexAdapter } from "./codex-adapter";
import { demoFile, demoIntake } from "../seed";
import type { CaseFile, TurnVerdict } from "@/types/case";

interface Schema { type: string; properties?: Record<string, Schema>; required?: string[]; additionalProperties?: boolean; items?: Schema }
function assertStrict(schema: Schema) {
  if (schema.type === "object") {
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.required!.slice().sort(), Object.keys(schema.properties!).sort());
    Object.values(schema.properties!).forEach(assertStrict);
  } else if (schema.type === "array") assertStrict(schema.items!);
}

test("Codex gets read-only argv, strict task schemas and stdin; JSONL progress precedes grounded results", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "court project & "));
  t.after(() => rm(dir, { recursive: true }));
  await mkdir(path.join(dir, "src"));
  await writeFile(path.join(dir, "src", "case.py"), "# main\r\nfrom jobs import run\r\nif ready:\r\n    run()\r\n");
  const intake = { ...demoIntake, intensity: "gentle" as const, projectPath: dir, scopes: ["src"], spec: "주문 확인" };
  const file = { ...demoFile,
    evidence: demoFile.evidence.map(e => ({ ...e, file: "src/case.py", line: 2, excerpt: "from jobs import run\nif ready:\n    run()", symbol: "run" })),
    questions: demoFile.questions.map(({ followUps: _unused, ...q }) => ({ ...q, focusLine: 4,
      prompt: q.interactionType === "chat" ? "왜 `run`을 준비된 경우에만 호출하나요? 조건 없이 호출하면 어떻게 되나요?" : q.prompt })) };
  const progress: string[] = [], temps: string[] = [];
  let output: unknown = file;
  const ai = new CodexAdapter(dir, async call => {
    const schema = call.args[call.args.indexOf("--output-schema") + 1], result = call.args[call.args.indexOf("-o") + 1];
    assert.deepEqual(call.args, ["exec", "-s", "read-only", "-C", dir, "--skip-git-repo-check", "--ephemeral", "--output-schema", schema, "-o", result, "--json", "-"]);
    const protocol = JSON.parse(await readFile(schema, "utf8"));
    assert.equal(protocol.type, "object");
    assertStrict(protocol);
    assert.deepEqual(Object.keys(protocol.properties).sort(), Object.keys(output as object).sort());
    temps.push(path.dirname(schema));
    if (output === file) {
      assert.match(call.stdin, /주문 확인/);
      assert.match(call.stdin, /gentle/);
      assert.ok(protocol.properties.evidence.items.required.includes("symbol"));
      const guide = protocol.properties.questions.items.properties.studyGuide;
      assert.deepEqual(guide.required.slice().sort(), ["howToEvolve", "symbols", "whatItDoes", "whyDesigned"]);
      assert.deepEqual(guide.properties.symbols.items.required.slice().sort(), ["kind", "name", "role"]);
      assert.match(call.stdin, /src\/case\.py/);
      call.onLine("not a JSON event");
      call.onLine('{"type":"item.started","item":{"type":"command_execution","command":"secret"}}');
      assert.match(progress.at(-1)!, /파일/);
      assert.doesNotMatch(progress.at(-1)!, /secret/);
    }
    await writeFile(result, JSON.stringify(output));
  }, m => progress.push(m));
  const prepared = await ai.prepare(intake);
  for (const [i, q] of prepared.questions.entries()) {
    assert.equal(q.prompt, (q.interactionType === "chat" ? "src/case.py:4 · " : "") + file.questions[i].prompt);
  }
  output = { ruling: "PASS", prosecutorMood: "idle", defenseMood: "idle", cutIn: "NONE", message: "인정", citedEvidenceId: "E02", followUpQuestion: "", assistantExplanation: "" };
  const question = file.questions[0];
  const verdict = await ai.evaluate(question, { questionId: question.id, text: "답변" });
  assert.equal(verdict.citedEvidenceId, "E02");
  assert.equal(verdict.followUpQuestion, undefined);
  output = { passed: true, feedback: "충분합니다." };
  assert.equal(await ai.reconsider(question, "설명"), true);
  for (const change of [{ line: 5 }, { excerpt: "from jobs import run\nif ready:\n    stop()" }, { symbol: "ru" }]) {
    output = { ...file, evidence: file.evidence.map(e => ({ ...e, ...change })) };
    await assert.rejects(ai.prepare(intake), { status: 502 });
  }
  output = { ...file, questions: file.questions.map(q => ({ ...q, focusLine: 3 })) };
  await assert.rejects(ai.prepare(intake), { status: 502 });
  output = { ...file, questions: [file.questions[0]] };
  await assert.rejects(ai.prepare(intake), { status: 502 });
  for (const temp of temps) await assert.rejects(access(temp), { code: "ENOENT" });
});

test("Codex receives the selected hearing intensity and only delivers coaching in non-strict mentor hearings", async () => {
  let level: "gentle" | "standard" | "strict" = "gentle";
  let ruling = "PASS";
  const ai = new CodexAdapter(".", async call => {
    assert.match(call.stdin.split("파일은 수정하지 마라.")[0], new RegExp(level));
    await writeFile(call.args[call.args.indexOf("-o") + 1], JSON.stringify({
      ruling, prosecutorMood: "idle", defenseMood: "idle", cutIn: "NONE", message: "판정",
      citedEvidenceId: "E02", followUpQuestion: "무엇을 조회하나요?", assistantExplanation: "세션으로 구매자를 확인합니다.",
    }));
  });
  for (const [intensity, mode, hasExplanation] of [
    ["gentle", "mentor", true], ["standard", "mentor", true], ["strict", "mentor", false], ["standard", "interview", false],
  ] as const) {
    level = intensity;
    for (ruling of ["PASS", "PRESS", "OBJECTION"]) {
      const result = await ai.evaluate(demoFile.questions[0], { questionId: "Q01", text: "세션" },
        { mode, intensity, evidence: demoFile.evidence, attempts: [] });
      assert.equal(result.assistantExplanation, hasExplanation ? "세션으로 구매자를 확인합니다." : undefined);
    }
  }
});

test("a Ruby predicate can be cited; a substring citation or an exposed answer file cannot", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "court-ruby-"));
  t.after(() => rm(dir, { recursive: true }));
  await mkdir(path.join(dir, "src"));
  const excerpt = "return order if order.paid?";
  await writeFile(path.join(dir, "src", "billing.rb"), excerpt);
  let symbol = "paid?", chat = "왜 paid? 결과를 검사합니까? 검사를 생략하면 어떤 결과가 생깁니까?", puzzle = "결제를 생략하는 조건을 보여주는 증거는?";
  const ai = new CodexAdapter(dir, async call => {
    const evidence = demoFile.evidence.map(e => ({ ...e, file: "src/billing.rb", line: 1, excerpt, symbol }));
    const questions = demoFile.questions.map(({ followUps: _unused, ...q }) => ({ ...q, focusLine: 1,
      prompt: q.interactionType === "chat" ? chat : puzzle }));
    await writeFile(call.args[call.args.indexOf("-o") + 1], JSON.stringify({ ...demoFile, evidence, questions }));
  });
  const intake = { ...demoIntake, projectPath: dir };
  assert.match((await ai.prepare(intake)).questions[0].prompt, /src\/billing.rb:1.*paid\?/);
  symbol = "order"; chat = "왜 `reorder`를 호출합니까?";
  await assert.rejects(ai.prepare(intake), { status: 502 });
  chat = "왜 `order`를 바로 반환합니까?";
  for (const answerFile of ["src/billing.rb:1", "billing.rb"]) {
    puzzle = `${answerFile}에서 어느 증거를 골라야 하나요?`;
    await assert.rejects(ai.prepare(intake), { status: 502 });
  }
});

test("scoped hearings retain only grounded, approved questions and their exhibits", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "court-scope-"));
  t.after(() => rm(dir, { recursive: true }));
  const selection = { scopes: ["src"], partScope: "워커가 준비된 뒤에만 작업을 시작한다." };
  const intake = { ...demoIntake, ...selection, projectPath: dir, spec: "서비스 전반의 요구 사항" };
  const excerpt = "if ready: run()";
  await mkdir(path.join(dir, "src"));
  await writeFile(path.join(dir, "src", "worker.py"), excerpt);
  const file = { ...demoFile,
    evidence: [{ id: "E", file: "src/worker.py", kind: "code", line: 1, excerpt, symbol: "run", title: "실행 조건" }],
    questions: demoFile.questions.map(({ followUps: _unused, ...question }) => ({ ...question, focusLine: 1, evidenceId: "E",
      prompt: question.interactionType === "chat" ? "왜 `run` 호출을 미루나요?" : "준비 전에 실행되지 않는 증거는?" })) };
  const findings = file.questions.map(q => ({ questionId: q.id, evidenceId: "E", relevant: true,
    scopeQuote: "준비된 뒤에만", evidenceQuote: "if ready:", reason: "준비 상태 검사가 작업 실행을 막는 조건입니다." }));
  const question = file.questions[0];
  const replies: unknown[] = [];
  const ai = new CodexAdapter(dir, async call => {
    const data = JSON.parse(call.stdin.split("\n").at(-1)!);
    assert.equal(data.partScope, selection.partScope);
    assert.deepEqual(data.scopes, selection.scopes);
    if (data.items) {
      for (const item of data.items) {
        assert.equal(item.question.evidenceId, item.evidence.id);
        assert.equal(item.evidence.excerpt, excerpt);
      }
    } else if (data.tree) assert.equal(data.spec, intake.spec);
    const schema = JSON.parse(await readFile(call.args[call.args.indexOf("--output-schema") + 1], "utf8"));
    assertStrict(schema);
    await writeFile(call.args[call.args.indexOf("-o") + 1], JSON.stringify(replies.shift()));
  });
  replies.push(file, { findings });
  const prepared: CaseFile = await ai.prepare(intake);
  assert.deepEqual(prepared.questions.map(q => q.id), file.questions.map(q => q.id));
  replies.push(file, { findings: [...findings.slice(1), findings[1]] });
  await assert.rejects(ai.prepare(intake), { status: 502 });
  replies.push(file, { findings: [{ ...findings[0], evidenceQuote: "return idle" }, ...findings.slice(1)] });
  await assert.rejects(ai.prepare(intake), { status: 502 });
  const rejected = { ...findings[0], relevant: false, reason: "화면 표시 여부는 작업 실행 조건과 별개입니다." };
  const offTopic = { ...question, evidenceId: "other", prompt: "왜 `run`의 작업 기록 화면은 녹색인가요?" };
  const mixed = { ...file, evidence: [...file.evidence, { ...file.evidence[0], id: "other" }],
    questions: [offTopic, file.questions[1], { ...file.questions[2], focusLine: 99 }] };
  replies.push(mixed, { findings: [findings[1], { ...rejected, evidenceId: "other" }] });
  const single = await ai.prepare(intake);
  assert.deepEqual(single.questions.map(q => q.id), [file.questions[1].id]);
  assert.deepEqual(single.evidence.map(e => e.id), ["E"]);
  replies.push({ ...file, questions: [question] }, { findings: [findings[0]] });
  assert.deepEqual((await ai.prepare(intake)).questions.map(q => q.id), [question.id]);
  replies.push({ ...file, questions: [question] }, { findings: [rejected] });
  await assert.rejects(ai.prepare(intake), { status: 422, message: /담당 범위 검토에서 모든 질문이 제외/ });
  replies.push({ ...file, questions: [] });
  await assert.rejects(ai.prepare(intake), { status: 422, message: /제안한 질문이 없/ });
  replies.push({ ...file, questions: [{ ...question, evidenceId: "missing" }] });
  await assert.rejects(ai.prepare(intake), { status: 422, message: /원본 코드와 대조해 확인할 수 있는 인용이 없/ });
  const context = { selection, evidence: prepared.evidence, mode: intake.mode, attempts: [] };
  replies.push({ passed: false, feedback: "책임 밖의 설명입니다." });
  assert.equal(await ai.reconsider(question, "화면은 녹색입니다.", context), false);
  assert.equal(replies.length, 0);
});

test("a scoped failure locates named files only within the scanned project", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "court-named-scope-"));
  t.after(() => rm(dir, { recursive: true }));
  for (const folder of ["api", "core", "ui", "build"]) await mkdir(path.join(dir, folder));
  for (const file of ["api/Order.java", "api/Cart.java", "core/Cart.java", "core/CaseOnly.java", "ui/View.java",
    "ui/package.json", "api/package.json", "api/Makefile", "ui/Ghost.java", "build/Generated.java"])
    await writeFile(path.join(dir, file), "");
  const ai = new CodexAdapter(dir, async call => {
    await writeFile(call.args[call.args.indexOf("-o") + 1], JSON.stringify({ ...demoFile, questions: [], evidence: [] }));
  });
  const partScope = "`Order.java`와 core\\Cart.java, CORE/caseonly.java, View.java, ./ui/package.json, Makefile, " +
    "missing/Ghost.java 및 Generated.java를 담당합니다.";
  const project = await realpath(dir);
  await assert.rejects(ai.prepare({ ...demoIntake, projectPath: dir, scopes: ["api", "core"], partScope }), error => {
    if (!(error instanceof Error)) return false;
    assert.ok(error.message.includes(project));
    assert.match(error.message, /선택 폴더: api, core/);
    const entries = (label: string) => new Set(error.message.split("\n")
      .find(line => line.startsWith(label))?.slice(label.length).split(", "));
    const inside = ["api/Order.java", "core/Cart.java", "api/Makefile"];
    const missing = ["missing/Ghost.java", "Generated.java"];
    if (process.platform === "win32") inside.push("core/CaseOnly.java");
    else missing.push("CORE/caseonly.java");
    assert.deepEqual(entries("선택 폴더 안: "), new Set(inside));
    assert.deepEqual(entries("선택 폴더 밖: "), new Set(["ui/View.java", "ui/package.json"]));
    assert.deepEqual(entries("프로젝트 스캔에서 찾지 못함: "), new Set(missing));
    return true;
  });
});

test("scoped review checks every displayed verdict field and never requests a discarded final follow-up", async () => {
  const question = demoFile.questions[0];
  const selection = { partScope: "구매자만 자기 영수증을 볼 수 있습니다.", scopes: ["src"] };
  const answer = { questionId: question.id, text: "소유권을 먼저 확인합니다." };
  const offTopic = "화면 색상은 어떻게 정하나요?";
  const base: TurnVerdict = { ruling: "PASS", prosecutorMood: "idle", defenseMood: "idle", cutIn: "NONE",
    citedEvidenceId: question.evidenceId, message: "구매자를 먼저 확인합니다.", assistantExplanation: "다른 구매자의 영수증을 반환하지 않습니다." };
  for (const [ruling, extra, final, rejected] of [
    ["PASS", { message: offTopic }, false, true],
    ["OBJECTION", { assistantExplanation: offTopic }, false, true],
    ["PRESS", { followUpQuestion: offTopic }, false, true],
    ["PRESS", {}, true, false],
    ["PRESS", { message: offTopic }, true, true],
  ] as const) {
    const expected = { ...base, ruling, ...extra };
    const context = { mode: demoIntake.mode, selection, evidence: demoFile.evidence,
      attempts: final ? [1, 2].map(() => ({ text: answer.text, verdict: base })) : [] };
    let reviewed = false;
    const ai = new CodexAdapter(".", async call => {
      const data = JSON.parse(call.stdin.split("\n").at(-1)!);
      assert.equal(data.partScope, selection.partScope);
      const schema = JSON.parse(await readFile(call.args[call.args.indexOf("--output-schema") + 1], "utf8"));
      const output = call.args[call.args.indexOf("-o") + 1];
      if (!data.items) {
        assert.equal(Object.hasOwn(schema.properties, "followUpQuestion"), !final);
        await writeFile(output, JSON.stringify(final ? expected : { followUpQuestion: "", ...expected }));
        return;
      }
      const [item] = data.items;
      assert.deepEqual(item.verdict, expected);
      assert.equal(item.question.id, question.id);
      assert.equal(item.evidence.id, question.evidenceId);
      reviewed = true;
      await writeFile(output, JSON.stringify({ findings: [{ questionId: question.id, evidenceId: question.evidenceId, relevant: !rejected,
        scopeQuote: "구매자만", evidenceQuote: "findOrder", reason: "인용된 조회가 구매자 범위를 제한합니다." }] }));
    });
    const result = ai.evaluate(question, answer, context);
    if (rejected) await assert.rejects(result, { status: 422 });
    else assert.deepEqual(await result, expected);
    assert.ok(reviewed);
  }
});
