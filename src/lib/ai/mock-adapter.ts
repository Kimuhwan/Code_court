import type { Answer, Intake, InterviewQuestion, Ruling, TurnVerdict } from "@/types/case";
import { resolveIntensity } from "@/types/case";
import { prepareDemo } from "../seed";
import { canAskFollowUp } from "../session";
import type { CourtAdapter, EvaluationContext } from "./adapter";

const reactions: Record<Ruling, Omit<TurnVerdict, "message">> = {
  PASS: { ruling: "PASS", prosecutorMood: "shocked", defenseMood: "idle", cutIn: "NONE" },
  PRESS: { ruling: "PRESS", prosecutorMood: "confident", defenseMood: "sweat", cutIn: "HOLD_IT" },
  OBJECTION: { ruling: "OBJECTION", prosecutorMood: "objection", defenseMood: "sweat", cutIn: "OBJECTION" },
};
const defenseClaims: Record<string, RegExp[]> = {
  Q01: [/(?:(?:검사하지 않고|검사 전에|확인 전에|확인 없이) (?:기존 영수증을 )?반환하면|순서가 바뀌면|먼저 반환하면|먼저 돌려주면) (?:남의 |타인의 |다른 구매자의 )?(?:영수증이|결제 내역이) (?:노출|유출)(?:됩니다|된다|될 수 있습니다|될 수 있다)[.!]?\s*$|(?:확인|검사)해야 (?:영수증 |결제 내역 )?(?:노출|유출)을 (?:막습니다|막을 수 있습니다|방지합니다)[.!]?\s*$/u],
  Q03: [
    /빠르(?:고|지만|므로|기 때문)|빠르게 조회할 수 있|단순(?:하고|하지만)/u,
    /사라(?:져|집니다|진다)|기록이 없(?:어|습니다)|공유하지 않(?:습니다|는다)|공유되지 않(?:습니다|는다)|초기화(?:되어|됩니다)/u,
    /(?:중복 청구|재청구)(?:가 가능합니다|가 발생합니다|될 수 있습니다|를 막지 못합니다)[.!]?\s*$|(?:다시|두 번) 청구(?:합니다|됩니다|할 수 있습니다|될 수 있습니다)[.!]?\s*$/u,
  ],
  Q05: [/(?:재사용(?:해야|하면)|같은 키를 (?:보내면|쓰면)|고정하면) (?:결제사가 )?(?:(?:최초|기존|같은) (?:청구 결과|결과|영수증)[을를] (?:반환합니다|돌려줍니다|찾습니다|받습니다)|중복 청구를 (?:막습니다|막을 수 있습니다|방지합니다))[.!]?\s*$/u],
};
function assess(q: InterviewQuestion, text: string) {
  const normalized = text.normalize("NFKC").toLowerCase().replace(/[ \t]+/g, " ");
  const terms = q.concepts.map(group => group.find(term => normalized.includes(term.toLowerCase())));
  const claims = q.followUps && defenseClaims[q.id];
  const supported = !claims || claims.every(pattern => pattern.test(normalized));
  const ruling: Ruling = terms.every(Boolean) && supported ? "PASS" : terms.some(Boolean) ? "PRESS" : "OBJECTION";
  return { terms, ruling };
}
export class MockCourtAdapter implements CourtAdapter {
  async prepare(intake: Intake) {
    return prepareDemo(resolveIntensity(intake));
  }
  async evaluate(q: InterviewQuestion, answer: Answer, context?: EvaluationContext): Promise<TurnVerdict> {
    const { terms, ruling: defenseRuling } = assess(q, [...(context?.attempts.map(a => a.text) ?? []), answer.text].join("\n"));
    const ruling = q.interactionType === "present_evidence"
      ? answer.evidenceId === q.evidenceId ? "PASS" : "OBJECTION"
      : defenseRuling;
    const intensity = resolveIntensity(context ?? { mode: "mentor" });
    const introduction = intensity === "gentle"
      ? { PASS: "잘 짚었어요! 코드에서 근거를 찾았네요.", PRESS: "좋은 출발이에요. 한 단계만 더 따라가 볼까요?", OBJECTION: "괜찮아요. 기록을 함께 다시 읽어 봐요." }
      : intensity === "strict" ? { PASS: "입증됐습니다.", PRESS: "근거 부족. 보충하세요.", OBJECTION: "기각. 근거를 확인하지 못했습니다." }
      : { PASS: "인정합니다.", PRESS: "잠깐! 설명이 더 필요합니다.", OBJECTION: "이의 있음! 근거를 확인하지 못했습니다." };
    const guide = q.studyGuide;
    const explanation = intensity === "gentle" && guide
      ? [guide.whatItDoes, ...guide.symbols.map(s => `${s.name}: ${s.role}`), guide.whyDesigned, guide.howToEvolve].join("\n")
      : q.explanation;
    const assessment = ruling === "PASS" ? q.explanation : ruling === "PRESS"
      ? `‘${terms.filter(Boolean).join("’, ‘")}’을 언급했습니다. 데모의 정해진 기준으로는 선택의 이유와 결과를 모두 확인하지 못했습니다.`
      : q.interactionType === "present_evidence" ? "제출한 증거로는 이 주장을 반박할 수 없습니다."
      : "데모의 정해진 기준으로는 이 코드가 해당 순서나 값을 택한 이유를 확인하지 못했습니다.";
    return { ...reactions[ruling], message: `${introduction[ruling]} ${assessment}`, citedEvidenceId: q.evidenceId,
      ...(ruling === "PRESS" && canAskFollowUp(context?.attempts ?? []) && { followUpQuestion: q.followUps?.[terms.indexOf(undefined)] ?? q.hint }),
      ...(context?.mode !== "interview" && intensity !== "strict" && { assistantExplanation: explanation }) };
  }
  async reconsider(q: InterviewQuestion, explanation: string) {
    return assess(q, explanation).ruling === "PASS";
  }
}
