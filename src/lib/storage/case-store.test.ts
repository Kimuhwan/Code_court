import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { CaseStore } from "./case-store";
import { demoFile, demoIntake } from "../seed";
import type { CourtAdapter } from "../ai/adapter";
import { results, retrialQueue } from "../session";

async function directory(t: TestContext) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "code-court-"));
  t.after(() => rm(dir, { recursive: true }));
  return dir;
}
test("a reopened JSON store lists the case and resumes the submitted answer and verdict", async t => {
  const dir = await directory(t), store = new CaseStore(dir);
  const s = await store.create({ ...demoIntake, projectPath: "study/shop", mode: "interview" });
  const answer = { questionId: "Q01", text: "소유권 검사 전에 반환하면 영수증이 노출됩니다." };
  await store.turn(s.id, answer);
  const reopened = new CaseStore(dir);
  assert.equal(reopened.list()[0].answered, 1);
  assert.equal(reopened.get(s.id).intake.projectPath, "study/shop");
  assert.equal(reopened.get(s.id).turns[0].text, answer.text);
  assert.equal(reopened.get(s.id).turns[0].verdict.ruling, "PASS");
  await assert.rejects(reopened.turn(s.id, answer), { status: 409 });
});
test("a private saved record is unavailable by ID and does not hide ordinary cases", async t => {
  const dir = await directory(t), store = new CaseStore(dir);
  const regular = await store.create(demoIntake);
  const id = "00000000-0000-0000-0000-000000000001";
  const file = path.join(dir, `${id}.json`);
  const saved = JSON.stringify({ ...regular, id, intake: { ...regular.intake, demoVariant: "gyeongbaek" } });
  await writeFile(file, saved);
  assert.deepEqual(store.list().map(s => [s.id, s.resumeAt]), [[regular.id, "briefing"]]);
  assert.throws(() => store.get(id), { status: 404 });
  assert.throws(() => store.delete(id), { status: 404 });
  assert.equal(await readFile(file, "utf8"), saved);
});
test("retrial considers only two missed questions and awards credit only for a relevant explanation", async t => {
  const store = new CaseStore(await directory(t));
  let s = await store.create(demoIntake);
  await assert.rejects(store.retrial(s.id, "Q01", "아직 개정 전입니다."), { status: 409 });
  for (const q of s.file.questions) s = await store.turn(s.id, { questionId: q.id, text: "모릅니다.", evidenceId: "E01" });
  s = await store.retrial(s.id, "Q01", "주문 소유권을 확인해야 영수증 노출을 막습니다.");
  assert.equal(s.retrials[0].passed, true);
  s = await store.retrial(s.id, "Q02", "파일을 보았습니다.");
  assert.equal(s.retrials[1].passed, false);
  assert.deepEqual(retrialQueue(s), []);
  assert.equal(results(store.get(s.id)).score, 20);
  await assert.rejects(store.retrial(s.id, "Q03", "추가 신청"), { status: 409 });
});

test("two PRESS follow-ups stay on one question and score its final ruling only once", async t => {
  const dir = await directory(t);
  const store = new CaseStore(dir), s = await store.create(demoIntake);
  const partial = { questionId: "Q01", text: "소유권 검사입니다." };
  const next = { questionId: "Q02", text: "", evidenceId: "E04" };
  for (let i = 1; i <= 2; i++) {
    const pressed = await new CaseStore(dir).turn(s.id, partial);
    assert.equal(pressed.turns.length, 1);
    assert.equal(pressed.turns[0].attempts.length, i);
    assert.equal(pressed.turns[0].resolved, false);
    assert.ok(pressed.turns[0].verdict.followUpQuestion);
    assert.equal(store.list()[0].answered, 0);
    await assert.rejects(store.turn(s.id, next), { status: 409 });
  }
  const final = await store.turn(s.id, partial);
  assert.equal(final.turns[0].attempts.length, 3);
  assert.equal(final.turns[0].resolved, true);
  assert.equal(final.turns[0].verdict.followUpQuestion, undefined);
  assert.equal(final.trust, 54);
  await assert.rejects(store.turn(s.id, partial), { status: 409 });
  assert.equal((await store.turn(s.id, next)).turns[1].verdict.ruling, "PASS");
});

test("an answer to the follow-up can supply the missing concept and resolve immediately", async t => {
  const store = new CaseStore(await directory(t)), s = await store.create(demoIntake);
  await store.turn(s.id, { questionId: "Q01", text: "주문 소유권을 확인합니다." });
  const completed = await store.turn(s.id, { questionId: "Q01", text: "순서가 바뀌면 타인의 영수증이 노출됩니다." });
  assert.equal(completed.turns[0].verdict.ruling, "PASS");
  assert.equal(completed.turns[0].resolved, true);
  assert.equal(completed.trust, 72);
});

test("deleting one case neither permits traversal nor affects another saved case", async t => {
  const store = new CaseStore(await directory(t));
  const a = await store.create(demoIntake), b = await store.create(demoIntake);
  assert.throws(() => store.delete(`../cases/${b.id}`), { status: 404 });
  store.delete(a.id);
  assert.throws(() => store.get(a.id), { status: 404 });
  assert.throws(() => store.delete(a.id), { status: 404 });
  assert.deepEqual(store.list().map(entry => entry.id), [b.id]);
});

test("legacy scopes and previously scored PRESS verdicts resume as a mock case", async t => {
  const dir = await directory(t), store = new CaseStore(dir), s = await store.create(demoIntake);
  const file = path.join(dir, `${s.id}.json`), legacy = JSON.parse(await readFile(file, "utf8"));
  delete legacy.engine; delete legacy.intake.scopes; legacy.intake.scope = "all";
  delete legacy.intake.intensity; legacy.intake.mode = "interview";
  legacy.turns = [{ questionId: "Q01", text: "세션", verdict: { ruling: "PRESS" } }];
  await writeFile(file, JSON.stringify(legacy));
  const reopened = store.get(s.id);
  assert.equal(reopened.engine, "mock");
  assert.equal(reopened.intake.intensity, "strict");
  assert.equal(store.list()[0].intensity, "strict");
  assert.deepEqual(reopened.intake.scopes, ["."]);
  assert.equal(store.list()[0].answered, 1);
  assert.equal(reopened.turns[0].attempts[0].text, "세션");
});

test("saved Codex sessions use their project adapter for the hearing and retrial", async t => {
  const dir = await directory(t);
  const selection = { partScope: "구매자에 따른 영수증 접근 권한", scopes: ["src"] };
  const ai: CourtAdapter = {
    async prepare() { return { ...demoFile, questions: demoFile.questions.slice(0, 1) }; },
    async evaluate(_q, _answer, context) { assert.equal(context?.intensity, "gentle"); assert.deepEqual(context?.selection, selection); return { ruling: "OBJECTION", prosecutorMood: "idle", defenseMood: "idle", cutIn: "NONE", message: "재심 필요" }; },
    async reconsider(_q, _text, context) { assert.equal(context?.intensity, "gentle"); assert.deepEqual(context?.selection, selection); return true; },
  };
  const makeStore = () => new CaseStore(dir, undefined, projectPath => { assert.equal(projectPath, dir); return ai; });
  await assert.rejects(makeStore().create({ ...demoIntake, ...selection }), { status: 400 });
  const s = await makeStore().create({ ...demoIntake, ...selection, intensity: "gentle", projectPath: dir, githubRepo: "shop/checkout" }, "codex");
  assert.equal(makeStore().list()[0].engine, "codex");
  const heard = await makeStore().turn(s.id, { questionId: "Q01", text: "세션 영수증" });
  assert.equal(heard.turns[0].verdict.ruling, "OBJECTION");
  assert.equal(heard.trust, 52);
  assert.equal((await makeStore().retrial(s.id, "Q01", "보충 설명")).retrials[0].passed, true);
});
