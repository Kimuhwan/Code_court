import type { Answer, Attempt, CaseFile, Evidence, Intake, Intensity, InterviewQuestion, Mode, TurnVerdict } from "@/types/case";

export interface PartSelection { partScope: string; scopes: string[] }
export function partSelection(intake: Intake): PartSelection | undefined {
  return intake.partScope ? { partScope: intake.partScope, scopes: intake.scopes } : undefined;
}

export interface EvaluationContext {
  selection?: PartSelection;
  mode: Mode;
  intensity?: Intensity;
  evidence: Evidence[];
  attempts: Attempt[];
}

export interface CourtAdapter {
  prepare(intake: Intake): Promise<CaseFile>;
  evaluate(question: InterviewQuestion, answer: Answer, context?: EvaluationContext): Promise<TurnVerdict>;
  reconsider(question: InterviewQuestion, explanation: string, context?: EvaluationContext): Promise<boolean>;
}
