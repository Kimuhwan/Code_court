"use client";
import { useState } from "react";
import Link from "next/link";
import { axes, resolveIntensity, type CaseSession } from "@/types/case";
import { CodeExhibit } from "./code-exhibit";
import { IntensityBadge, StudyGuideCard } from "./study-guide";
import { results, retrialQueue } from "@/lib/session";
import { GithubBadge, Heading, post } from "./shared";
import { Icon } from "./art";

const subtitles: Record<string,string> = {
  S: "이의 없음! 모든 증거가 진실을 가리킨다.",
  A: "결정적 변론! 마지막 반론이 무너졌다.",
  B: "변론 성립! 흩어진 단서가 하나로 이어졌다.",
  C: "아직 남은 모순! 해답은 법정 기록 속에 있다.",
};
export function Verdict({ initial }: { initial: CaseSession }) {
  const [s, setSession] = useState(initial), [text, setText] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const queue = retrialQueue(s), q = s.file.questions.find(q => q.id === queue[0]?.questionId);
  const { breakdown, grade, score } = results(s);
  const intensity = resolveIntensity(s.intake);
  const source = s.file.evidence.find(e => e.id === q?.evidenceId);
  async function reconsider() {
    if (!q || busy) return;
    setBusy(true); setError("");
    try { setSession(await post<CaseSession>(`/api/cases/${s.id}/retrial`, { questionId: q.id, text })); setText(""); }
    catch(e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <><Heading step={4} en="FINAL JUDGMENT" title="재심과 판결문" note={`${s.file.title}　/　심문 ${s.turns.length}건 종결`}/>
    {q ? <section className="paper retrial"><div className="panel-head"><Icon name="gavel"/><h2>재심 심리</h2><small>{s.retrials.length+1} / {queue.length+s.retrials.length}</small></div>
      <form className="sheet-body" onSubmit={e => {e.preventDefault(); void reconsider();}}><div className="kicker">SECOND HEARING · {q.id}</div><h3>{q.prompt}</h3>
        <p className="fine">놓친 쟁점을 한 문장으로 다시 설명하세요. 핵심을 짚으면 해당 문항이 통과로 정정됩니다.</p>
        <details className="evidence-card"><summary>판단 근거 확인</summary><p>{q.explanation}</p></details>
        {source && <CodeExhibit e={source} caseId={s.id} allowExpand/>}
        {intensity === "gentle" && <details key={q.id} className="guide-details"><summary>재심 학습 해설</summary><StudyGuideCard guide={q.studyGuide} explanation={q.explanation} hint={q.hint} showHint/></details>}
        <label className="field-title" htmlFor="retrial">재심 진술</label><textarea id="retrial" rows={3} value={text} required disabled={busy} onChange={e=>setText(e.target.value)}/><button disabled={busy || !text.trim()} className="btn primary">{busy ? "심리 중…" : "재심 진술 제출"} →</button>
        {busy && <p className="court-wait" role="status">{s.engine === "codex" ? "CODEX CLI가 재심 진술을 증거와 대조하고 있습니다…" : "재심 진술을 심리하고 있습니다…"}</p>}
        {error && <p className="error" role="alert">{error}</p>}</form></section>
      : <><section className="verdict-seal"><div className="grade" aria-hidden="true">{grade}</div><div><div className="kicker">JUDGMENT SEALED</div><h2>최종 판결 · {grade}등급</h2><strong className="verdict-line">{subtitles[grade]}</strong><p>종합 {score}점　/　신뢰도 {s.trust}　/　재심 {s.retrials.length}건</p><IntensityBadge intensity={intensity}/>{s.intake.githubRepo && <GithubBadge repo={s.intake.githubRepo}/>}</div></section>
        <div className="desk-grid"><section className="paper"><div className="panel-head"><Icon name="file"/><h2>문항별 판결 기록</h2><small>REVIEW</small></div><div className="sheet-body">
          {s.file.questions.map((q,i) => { const t=s.turns[i], r=s.retrials.find(r=>r.questionId===q.id), source=s.file.evidence.find(e=>e.id===q.evidenceId)!;
            return <article className="review" key={q.id}><div className="kicker">{q.id} · {axes[q.axis].name}<b className={`badge ${r?.passed?"PASS":t.verdict.ruling}`}>{r?.passed ? "재심 PASS" : t.verdict.ruling}</b></div>
              <h3>{q.prompt}</h3><dl><dt>내 답변</dt><dd>{t.text || s.file.evidence.find(e=>e.id===t.evidenceId)?.title}</dd>{r && <><dt>재심 진술 · {r.passed ? "인정" : "기각"}</dt><dd>{r.text}</dd></>}<dt>핵심 설명</dt><dd>{q.explanation}</dd></dl><code>{source.file}:{source.line}</code>
              <details className="guide-details" open={intensity === "gentle"}><summary>근거 코드 · 전체 학습 해설</summary><CodeExhibit e={source} caseId={s.id} allowExpand/>
                <StudyGuideCard guide={q.studyGuide} hint={q.hint} explanation={q.explanation} showHint/></details>
              {t.attempts.length > 1 && <details className="minutes"><summary>추궁 기록 · 진술 {t.attempts.length}회</summary><ol>{t.attempts.map((a,j) => <li key={j}><p><b>{j === 0 ? "최초 진술" : `추궁 ${j}`} · {a.verdict.ruling}</b><br/>{a.text || s.file.evidence.find(e => e.id === a.evidenceId)?.title}</p>
                <p>검사: {a.verdict.message}{a.verdict.followUpQuestion && <><br/>{a.verdict.followUpQuestion}</>}</p></li>)}</ol></details>}</article>; })}
        </div></section><aside className="side-stack"><section className="paper"><div className="panel-head"><Icon name="scale"/><h2>쟁점별 점수</h2></div><div className="sheet-body">
          {breakdown.map(({axis,score})=><div className="bar" key={axis}><label>{axes[axis].name}<b>{score}점</b></label><progress aria-label={axes[axis].name} max={100} value={score}/></div>)}</div></section><Link href="/" className="btn primary wide">접수실로 돌아가기 →</Link></aside></div></>}
  </>;
}
