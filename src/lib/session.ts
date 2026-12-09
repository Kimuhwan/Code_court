import { axes, type Attempt, type Axis, type CaseSession, type Intensity, type Ruling } from "@/types/case";

const trustChange = {
  gentle: { PASS: 15, PRESS: -3, OBJECTION: -8 },
  standard: { PASS: 12, PRESS: -6, OBJECTION: -14 },
  strict: { PASS: 10, PRESS: -10, OBJECTION: -20 },
};
export function adjustTrust(trust: number, ruling: Ruling, intensity: Intensity = "standard") {
  return Math.max(0, Math.min(100, trust + trustChange[intensity][ruling]));
}
export function answeredCount(s: CaseSession) { return s.turns.filter(t => t.resolved).length; }
export function canAskFollowUp(attempts: Attempt[]) { return attempts.length < 2; }
export function retrialQueue(s: CaseSession) {
  if (answeredCount(s) !== s.file.questions.length) return [];
  return s.turns.filter(t => t.verdict.ruling !== "PASS").slice(0, 2)
    .filter(t => !s.retrials.some(r => r.questionId === t.questionId));
}
export function results(s: CaseSession) {
  const points = (id: string) => s.retrials.some(r => r.questionId === id && r.passed) ? 100 :
    ({ PASS: 100, PRESS: 50, OBJECTION: 0 }[s.turns.find(t => t.questionId === id)?.verdict.ruling ?? "OBJECTION"]);
  const average = (ids: string[]) => ids.length ? Math.round(ids.reduce((sum, id) => sum + points(id), 0) / ids.length) : 0;
  const breakdown = (Object.keys(axes) as Axis[]).map(axis => ({
    axis, score: average(s.file.questions.filter(q => q.axis === axis).map(q => q.id)),
  }));
  const score = average(s.file.questions.map(q => q.id));
  return { breakdown, score, grade: score >= 95 ? "S" : score >= 80 ? "A" : score >= 60 ? "B" : "C" };
}
