import { test } from "node:test";
import assert from "node:assert/strict";
import type { InterviewQuestion } from "@/types/case";
import { MockCourtAdapter } from "./mock-adapter";
import { adjustTrust } from "../session";
import { demoFile, demoIntake, demoSourceFiles } from "../seed";

const ai = new MockCourtAdapter();
const [flow, contradiction] = demoFile.questions;
test("all demo levels accept their model defenses but never certify the opposite claims", async () => {
  const opposites: Record<string, string[]> = {
    Q01: ["주문 소유권을 확인할 필요가 없습니다. 영수증 노출 위험이 없습니다.",
      "소유권 확인 전에 영수증을 반환해도 노출될 수 있지 않습니다."],
    Q03: ["Map은 빠르고 서버 재시작 후에도 기록이 사라지지 않으므로 중복 청구는 불가능합니다.",
      "Map 조회는 빠르지만 서버의 기록이 사라지지 않습니다. 따라서 중복 청구가 가능합니다."],
    Q05: ["주문 키를 고정하거나 재사용할 필요가 없습니다. 매번 다른 키를 써도 중복 청구되지 않습니다.",
      "주문 키를 재사용하지 않으면 결제사가 기존 영수증을 반환합니다."],
  };
  for (const intensity of ["gentle", "standard", "strict"] as const) {
    const file = await ai.prepare({ ...demoIntake, intensity });
    for (const q of file.questions.filter(q => q.interactionType === "chat")) {
      const grade = (text: string) => ai.evaluate(q, { questionId: q.id, text }, { mode: "mentor", intensity, evidence: file.evidence, attempts: [] });
      assert.equal((await grade(q.explanation)).ruling, "PASS", `${intensity} ${q.id} model answer`);
      for (const opposite of opposites[q.id]) {
        assert.notEqual((await grade(opposite)).ruling, "PASS", `${intensity} ${q.id} opposite answer`);
        assert.equal(await ai.reconsider(q, opposite), false);
      }
    }
  }
});
test("demo questioning progresses from a single example to a storage tradeoff to cross-server recovery", async () => {
  for (const [intensity, subject] of [["gentle", /영수증 한 장/], ["standard", /데이터베이스/], ["strict", /다른 서버/]] as const) {
    const file = await ai.prepare({ ...demoIntake, intensity });
    assert.match(file.questions.find(q => q.id === "Q03")!.prompt, subject);
  }
});
test("a grounded account passes, an incomplete account is pressed, and an unrelated answer draws an objection", async () => {
  for (const [text, expected] of [["주문 소유권을 검사하지 않고 반환하면 남의 영수증이 노출됩니다.", "PASS"], ["주문 소유권을 검사합니다.", "PRESS"], ["findOrder user.id receipts", "OBJECTION"]]) {
    assert.equal((await ai.evaluate(flow, { questionId: flow.id, text })).ruling, expected);
  }
});
test("demo defense questions cite the identifier at its source line, while exhibit puzzles hide the citation", async () => {
  const file = await ai.prepare(demoIntake);
  for (const q of file.questions) {
    const exhibit = file.evidence.find(e => e.id === q.evidenceId)!;
    if (q.interactionType === "present_evidence") {
      assert.ok(!q.prompt.includes(exhibit.file));
      continue;
    }
    const citation = /^([^:]+):(\d+) · (.+)$/u.exec(q.prompt);
    assert.ok(citation);
    const [, fileName, line, question] = citation;
    assert.equal(fileName, exhibit.file);
    const source = demoSourceFiles[fileName].split("\n")[Number(line) - 1];
    const identifier = { Q01: "findOrder", Q03: "receipts", Q05: "idempotencyKey" }[q.id];
    assert.ok(identifier && source.includes(identifier) && question.includes(identifier));
  }
});
test("a partial defense gets a probe on the missing consequence; adding that consequence can pass retrial", async () => {
  const receipts = demoFile.questions.find(q => q.id === "Q03")!;
  const reason = "Map 조회는 빠르지만 서버 재시작 후 영수증은 사라집니다.";
  const partial = await ai.evaluate(receipts, { questionId: "Q03", text: reason });
  assert.equal(partial.ruling, "PRESS");
  assert.match(partial.followUpQuestion!, /결제사/);
  assert.equal(await ai.reconsider(receipts, reason), false);
  assert.equal(await ai.reconsider(receipts, `${reason} 그래서 재시도하면 중복 청구가 가능합니다.`), true);
});
test("presenting the conflicting gateway implementation sustains the objection; an unrelated exhibit does not", async () => {
  const present = (id: string) => ai.evaluate(contradiction, { questionId: contradiction.id, text: "", evidenceId: id });
  assert.equal((await present("E04")).ruling, "PASS");
  assert.equal((await present("E01")).ruling, "OBJECTION");
});
test("a saved question without defense probes still uses its original concepts and hint", async () => {
  const q: InterviewQuestion = { id: "Q01", axis: "flow", interactionType: "chat", evidenceId: "E02", prompt: "인증 후 무엇을 확인합니까?",
    explanation: "인증 후 기존 영수증을 찾습니다.", hint: "저장된 결과를 확인하세요.", concepts: [["인증"], ["영수증"]] };
  const partial = await ai.evaluate(q, { questionId: q.id, text: "인증합니다." });
  assert.equal(partial.ruling, "PRESS");
  assert.equal(partial.followUpQuestion, q.hint);
  assert.equal(await ai.reconsider(q, "인증 후 영수증을 찾습니다."), true);
});
test("trust never exceeds a full gauge or falls below an empty one", () => {
  assert.equal(adjustTrust(99, "PASS"), 100);
  assert.equal(adjustTrust(1, "OBJECTION"), 0);
  assert.equal(adjustTrust(1, "PRESS"), 0);
});

test("all three intensity levels score each final ruling differently", () => {
  for (const [level, scores] of [["gentle", [75, 57, 52]], ["standard", [72, 54, 46]], ["strict", [70, 50, 40]]] as const) {
    assert.deepEqual((["PASS", "PRESS", "OBJECTION"] as const).map(r => adjustTrust(60, r, level)), scores);
  }
});

test("gentle hearings teach the cited symbols on every ruling; strict hearings omit coaching", async () => {
  for (const [text, ruling] of [["주문 소유권 확인 전에 반환하면 영수증이 노출됩니다.", "PASS"], ["소유권을 확인합니다.", "PRESS"], ["모릅니다", "OBJECTION"]]) {
    const messages = new Set<string>();
    for (const intensity of ["gentle", "standard", "strict"] as const) {
      const result = await ai.evaluate(flow, { questionId: flow.id, text }, { intensity, mode: "mentor", evidence: demoFile.evidence, attempts: [] });
      assert.equal(result.ruling, ruling);
      messages.add(result.message);
      if (intensity === "gentle") {
        assert.match(result.assistantExplanation!, /requireSession/);
        assert.match(result.assistantExplanation!, /findOrder/);
        assert.ok(result.assistantExplanation!.includes(flow.studyGuide!.howToEvolve));
      } else assert.equal(result.assistantExplanation, intensity === "standard" ? flow.explanation : undefined);
    }
    assert.equal(messages.size, 3);
  }
});
