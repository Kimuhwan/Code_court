import assert from "node:assert/strict";
import { test } from "node:test";
import Court from "@/app/case/[id]/court/page";
import Verdict from "@/app/case/[id]/verdict/page";
import { demoFile, demoIntake } from "@/lib/seed";
import { caseStore } from "@/lib/storage/case-store";
import type { CaseSession, TurnVerdict } from "@/types/case";

test("a final unanswered PRESS keeps the courtroom accessible and the verdict closed", async t => {
  const question = demoFile.questions[0];
  const verdict: TurnVerdict = { ruling: "PRESS", cutIn: "HOLD_IT", message: "근거가 부족합니다.",
    followUpQuestion: "어떤 기록이 남습니까?", prosecutorMood: "confident", defenseMood: "sweat" };
  const session: CaseSession = { id: "pending", engine: "mock", createdAt: "", intake: demoIntake,
    file: { ...demoFile, questions: [question] }, trust: 60, retrials: [],
    turns: [{ questionId: question.id, text: "기록합니다.", resolved: false, verdict,
      attempts: [{ text: "기록합니다.", verdict }] }] };
  t.mock.method(caseStore, "get", () => session);
  const ctx = { params: Promise.resolve({ id: session.id }) };
  await assert.doesNotReject(() => Court(ctx));
  await assert.rejects(() => Verdict(ctx), { digest: "NEXT_REDIRECT;replace;/case/pending/court;307;" });
});
