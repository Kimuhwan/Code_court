export const axes = {
  flow: { name: "실행 흐름", detail: "요청이 거치는 경로" },
  spec_alignment: { name: "명세 일치", detail: "약속과 구현의 차이" },
  tradeoff: { name: "설계 선택", detail: "선택의 이점과 비용" },
  edge_case: { name: "예외 상황", detail: "경계에서의 동작" },
} as const;
export type Axis = keyof typeof axes;
export type Mode = "mentor" | "interview";
export const intensities = {
  gentle: { name: "입문 · 학습 모드", shortName: "입문", level: 1, en: "Gentle", summary: "코드를 함께 읽으며 역할과 실행 순서를 익힙니다.",
    features: ["기초 이해 질문", "모든 판정에 학습 해설"], defaultMode: "mentor" },
  standard: { name: "실전 · 표준 심문", shortName: "실전", level: 2, en: "Standard", summary: "코드의 근거를 들어 동작과 설계 선택을 설명합니다.",
    features: ["균형 잡힌 심문", "부분 답변에 후속 질문"], defaultMode: "mentor" },
  strict: { name: "압박 · 시니어 심문", shortName: "압박", level: 3, en: "Strict", summary: "동시성, 장애 복구와 설계의 한계까지 방어합니다.",
    features: ["경계 조건 검증", "심문 중 해설 없음"], defaultMode: "interview" },
} satisfies Record<string, { name: string; shortName: string; level: number; en: string; summary: string; features: string[]; defaultMode: Mode }>;
export type Intensity = keyof typeof intensities;
export type Engine = "mock" | "codex";
export interface Intake {
  projectPath: string;
  spec: string;
  partScope?: string;
  scopes: string[];
  includeDiff: boolean;
  mode: Mode;
  intensity?: Intensity;
  githubRepo?: string;
}
export function resolveIntensity(intake: Pick<Intake, "mode" | "intensity">): Intensity {
  return intake.intensity ?? (intake.mode === "interview" ? "strict" : "standard");
}
export interface CodeSymbolNote {
  name: string;
  kind: "class" | "function" | "method" | "interface" | "variable" | "module" | "file";
  role: string;
}
export interface StudyGuide {
  whatItDoes: string;
  symbols: CodeSymbolNote[];
  whyDesigned: string;
  howToEvolve: string;
}
export interface Evidence {
  id: string;
  kind: "spec" | "code" | "diff";
  title: string;
  file: string;
  line: number;
  excerpt: string;
  symbol?: string;
}
export interface InterviewQuestion {
  id: string;
  axis: Axis;
  interactionType: "chat" | "present_evidence";
  prompt: string;
  hint: string;
  evidenceId: string;
  explanation: string;
  concepts: string[][];
  followUps?: string[];
  studyGuide?: StudyGuide;
}
export interface CaseFile {
  title: string;
  summary: string;
  evidence: Evidence[];
  questions: InterviewQuestion[];
}
export type Ruling = "PASS" | "PRESS" | "OBJECTION";
export interface TurnVerdict {
  ruling: Ruling;
  prosecutorMood: "idle" | "confident" | "objection" | "shocked";
  defenseMood: "idle" | "sweat" | "assistant";
  cutIn: "NONE" | "OBJECTION" | "HOLD_IT";
  message: string;
  citedEvidenceId?: string;
  followUpQuestion?: string;
  assistantExplanation?: string;
}
export interface Answer {
  questionId: string;
  text: string;
  evidenceId?: string;
}
export interface Attempt { text: string; evidenceId?: string; verdict: TurnVerdict }
export interface Turn extends Answer { verdict: TurnVerdict; attempts: Attempt[]; resolved: boolean }
export interface CaseSession {
  engine: Engine;
  id: string;
  createdAt: string;
  intake: Intake;
  file: CaseFile;
  trust: number;
  turns: Turn[];
  retrials: { questionId: string; text: string; passed: boolean }[];
}
export interface CaseEntry {
  resumeAt: "briefing" | "court" | "verdict";
  engine: Engine;
  id: string;
  title: string;
  createdAt: string;
  answered: number;
  total: number;
  mode: Mode;
  intensity?: Intensity;
  githubRepo?: string;
}
