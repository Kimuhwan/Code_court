import { intensities, type CodeSymbolNote, type Intensity, type StudyGuide } from "@/types/case";

export function IntensityBadge({ intensity }: { intensity: Intensity }) {
  const { level, shortName } = intensities[intensity];
  return <span className={`intensity-badge ${intensity}`}><span aria-hidden="true">{"◆".repeat(level)}{"◇".repeat(3-level)}</span> LV.{level} {shortName}</span>;
}

const kindNames = { class: "클래스", function: "함수", method: "메서드", interface: "인터페이스", variable: "변수", module: "모듈", file: "파일" };
export function SymbolChipList({ symbols }: { symbols: CodeSymbolNote[] }) {
  if (!symbols.length) return <p className="fine">이 기록에는 별도로 정리된 심볼이 없습니다.</p>;
  return <ul className="symbol-list">{symbols.map((s, i) => <li key={`${s.name}-${i}`}><span>{kindNames[s.kind]}</span><code>{s.name}</code><p>{s.role}</p></li>)}</ul>;
}

type GuideProps = { guide?: StudyGuide; hint?: string; explanation?: string; showHint?: boolean; compact?: boolean };
export function StudyGuideCard({ guide, hint, explanation, showHint = false, compact = false }: GuideProps) {
  return <article className={`study-guide${compact ? " compact" : ""}`} aria-label="코드 학습 해설">
    <section><h3>01 · 이 코드는 무엇인가요?</h3><p>{guide?.whatItDoes || explanation || "이전 사건에는 코드 설명이 기록되지 않았습니다."}</p></section>
    {guide && <><section><h3>02 · 클래스 · 심볼 해부</h3><SymbolChipList symbols={guide.symbols}/></section>
      <section><h3>03 · 왜 이렇게 설계했을까요?</h3><p>{guide.whyDesigned}</p></section>
      <section><h3>04 · 어떻게 나아가야 할까요?</h3><p>{guide.howToEvolve}</p></section></>}
    {showHint && hint && <section><h3>05 · 답변 길잡이</h3><p>{hint}</p></section>}
  </article>;
}
