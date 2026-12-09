"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { axes, resolveIntensity, type CaseSession, type Turn } from "@/types/case";
import { answeredCount } from "@/lib/session";
import { Heading, post } from "./shared";
import { CodeExhibit } from "./code-exhibit";
import { PartScopeNote } from "./part-scope-note";
import { IntensityBadge, StudyGuideCard, SymbolChipList } from "./study-guide";
import { Icon } from "./art";

type Sound = "type" | "pass" | "press" | "objection" | "slam";
const cues: Record<Sound, [OscillatorType, number, number, number, number][]> = {
  type: [["square", 245, 214, .022, .012]],
  pass: [["triangle", 392, 392, .075, .09], ["triangle", 523, 523, .075, .09], ["triangle", 784, 784, .15, .08]],
  press: [["square", 440, 350, .09, .04], ["square", 440, 280, .14, .04]],
  objection: [["sawtooth", 880, 520, .09, .06], ["square", 640, 180, .19, .055]],
  slam: [["triangle", 165, 40, .13, .18]],
};
function useCourtAudio() {
  const [muted, setMuted] = useState(true);
  const audio = useRef<AudioContext | null>(null);
  useEffect(() => () => { void audio.current?.close(); }, []);
  function toggle() {
    if (muted) { audio.current ??= new AudioContext(); void audio.current.resume(); }
    else void audio.current?.suspend();
    setMuted(!muted);
  }
  function sound(which: Sound) {
    const a = audio.current;
    if (!a || a.state !== "running") return;
    let t = a.currentTime;
    for (const [wave, start, end, duration, volume] of cues[which]) {
      const osc = a.createOscillator(), gain = a.createGain();
      osc.type = wave; osc.frequency.setValueAtTime(start,t); osc.frequency.exponentialRampToValueAtTime(end,t+duration);
      gain.gain.setValueAtTime(volume,t); gain.gain.exponentialRampToValueAtTime(.001,t+duration);
      osc.connect(gain); gain.connect(a.destination); osc.start(t); osc.stop(t+duration);
      t += duration;
    }
  }
  return { muted, toggle, sound };
}
const captions = ["검사가 답변의 모순을 대조하고 있습니다…", "방청석이 웅성거리고 있습니다…", "증거 기록을 다시 확인하는 중…"];
function WaitingBar() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setIndex(i => (i + 1) % captions.length), 3000);
    return () => window.clearInterval(timer);
  }, []);
  return <p className="court-wait" role="status">{captions[index]}</p>;
}
function Dialogue({ line, onBlip }: { line: string; onBlip: () => void }) {
  const [count, setCount] = useState(0);
  const blip = useRef(onBlip);
  useEffect(() => { blip.current = onBlip; }, [onBlip]);
  useEffect(() => {
    if (count >= line.length) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setCount(line.length); return; }
    const timer = window.setTimeout(() => { if (count % 4 === 0) blip.current(); setCount(count + 1); }, 23);
    return () => window.clearTimeout(timer);
  }, [count, line]);
  return <button className="dialogue" aria-label={`검사: ${line}`} onClick={() => setCount(line.length)}><span className="speaker-name">검사</span><span aria-hidden="true">{line.slice(0,count)}<b className="cursor">▾</b></span></button>;
}
function CutIn({ objection }: { objection: boolean }) {
  return <svg className="cut-in" viewBox="0 0 340 114" role="img" aria-label={objection ? "이의 있음!" : "잠깐!"}>
    <path fill="#241720" stroke="#fff1d0" strokeWidth="4" d="m9 90 31-24-32-7 42-13-19-21 61 7-4-24 43 19 27-23 12 17 53-15-11 21 63-16-15 20 64-3-25 19 32 7-36 12 19 18-51-3 7 21-46-11-16 16-28-17-61 14 11-20-63 13 15-17z"/>
    <text x="169" y="77" textAnchor="middle" fill="#ffcc5d" stroke="#a93829" strokeWidth="6" paintOrder="stroke" fontFamily="Galmuri11, monospace" fontWeight="bold" fontSize="47">{objection ? "이의 있음!" : "잠깐!"}</text>
  </svg>;
}
export function Courtroom({ initial }: { initial: CaseSession }) {
  const router = useRouter(), audio = useCourtAudio();
  const [s, setSession] = useState(initial), [response, setResponse] = useState<Turn | null>(null);
  const [text, setText] = useState(""), [selected, setSelected] = useState("");
  const tabs = ["근거 코드", "학습 해설", "심문 조서"] as const;
  const [tab, setTab] = useState<typeof tabs[number]>("근거 코드");
  const [defending, setDefending] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [delta, setDelta] = useState<{ value: number; attempt: string } | null>(null);
  useEffect(() => {
    if (!delta) return;
    const timer = window.setTimeout(() => setDelta(null), 1600);
    return () => window.clearTimeout(timer);
  }, [delta]);
  const dialog = useRef<HTMLDialogElement>(null);
  const answered = answeredCount(s);
  const activeTurn = s.turns.find(t => !t.resolved);
  const reaction = activeTurn ?? response;
  const q = s.file.questions[response ? answered - 1 : answered];
  const presenting = !activeTurn && q.interactionType === "present_evidence";
  const intensity = resolveIntensity(s.intake);
  const reveal = q.interactionType === "chat" || !!response;
  const activeExhibit = s.file.evidence.find(e => e.id === (selected || (reveal ? q.evidenceId : "")));
  const guideUnlocked = intensity !== "strict" && (response || (intensity === "gentle" && reveal));
  const hint = intensity !== "strict" && s.intake.mode === "mentor" && tab === "학습 해설";
  const showDefense = !busy && !reaction && (hint || defending);
  const actor = showDefense ? "defense" : "prosecutor";
  const mood = showDefense ? hint ? "assistant" : s.turns.at(-1)?.verdict.defenseMood ?? "idle" : activeTurn ? "confident" : reaction?.verdict.prosecutorMood ?? "idle";
  const cutIn = activeTurn ? "HOLD_IT" : reaction?.verdict.cutIn ?? "NONE";
  const line = reaction ? [reaction.verdict.message, activeTurn?.verdict.followUpQuestion].filter(Boolean).join("\n") : q.prompt;
  const round = `${q.id}-${reaction?.attempts.length ?? 0}`;
  async function submit(evidenceId = selected) {
    if (busy || response) return;
    setBusy(true); setError("");
    audio.sound("slam");
    try {
      const updated = await post<CaseSession>(`/api/cases/${s.id}/turn`, { questionId: q.id, text, ...(presenting ? { evidenceId } : {}) });
      const turn = updated.turns.at(-1)!;
      if (updated.trust !== s.trust) setDelta({ value: updated.trust - s.trust, attempt: `${q.id}-${turn.attempts.length}` });
      setSession(updated); setResponse(turn.resolved ? turn : null);
      setDefending(false); setText(""); setSelected("");
      audio.sound(({ PASS: "pass", PRESS: "press", OBJECTION: "objection" } as const)[turn.verdict.ruling]);
    } catch(e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  function next() {
    if (answered === s.file.questions.length) { router.push(`/case/${s.id}/verdict`); return; }
    setTab("근거 코드"); setSelected(""); setResponse(null);
  }
  return <><Heading step={3} en="CROSS-EXAMINATION" title="법정 심문실" note={<>{s.file.title}　<IntensityBadge intensity={intensity}/></>}/>
    {s.intake.partScope && <details><summary>접수한 담당 범위 보기</summary><PartScopeNote partScope={s.intake.partScope}/></details>}
    <div className="court-grid"><section className="trial"><div className="hud"><span><i className="live-dot"/> 개정 중</span><IntensityBadge intensity={intensity}/>
      <div className="question-pips" aria-label={`심문 ${response ? answered : answered + 1} / ${s.file.questions.length}`} role="img">{s.file.questions.map((question,i) => <i key={question.id} className={question.id === q.id ? "current" : i < answered ? "complete" : ""}/>)}</div>
      <div className="trust">신뢰도 <span className={`trust-track ${s.trust >= 70 ? "high" : s.trust >= 35 ? "mid" : "low"}`} role="meter" aria-label="신뢰도" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.trust}><i style={{width:`${s.trust}%`}}/></span><b>{s.trust}</b>
        {delta && <span key={delta.attempt} role="status" aria-label={`신뢰도 변화 ${delta.value}`} className={`trust-delta ${delta.value < 0 ? "loss" : ""}`}>{delta.value >= 0 ? "+" : ""}{delta.value}</span>}</div>
      <button onClick={audio.toggle} aria-pressed={!audio.muted} aria-label={audio.muted ? "소리 켜기" : "소리 끄기"}><Icon name="speaker" size={15}/> {audio.muted ? "OFF" : "ON"}</button></div>
      <div key={`stage-${round}`} className={`stage ${actor}${cutIn === "OBJECTION" ? " shake" : ""}`} style={{backgroundImage:`url('/sprites/backgrounds/court-${actor}.png')`}}>
        <span className="stage-tag">COURTROOM · 01</span><img className="sprite" src={`/sprites/${actor}/${mood}.png`} alt={showDefense ? hint ? "변호인 조수" : "변호인" : "검사"}/>
        {!busy && cutIn !== "NONE" && <CutIn objection={cutIn === "OBJECTION"}/>}
        {busy && <WaitingBar/>}
      </div>
      <Dialogue key={`dialogue-${round}`} line={line} onBlip={() => audio.sound("type")}/>
      <div className="answer-area"><div className="kicker">QUESTION {String(response ? answered : answered + 1).padStart(2,"0")} / {String(s.file.questions.length).padStart(2,"0")} <i/> {axes[q.axis].name}
        {activeTurn && <b className="badge PRESS">추궁 {activeTurn.attempts.length}/2</b>}</div>
        {activeTurn && <p className="fine">원 심문 · {q.prompt}</p>}
        {reaction?.verdict.assistantExplanation && <div className="mentor-feedback" role="status"><strong>조수의 학습 해설</strong><p>{reaction.verdict.assistantExplanation}</p></div>}
        {response ? <div className="response-actions"><b className={`badge ${response.verdict.ruling}`}>{response.verdict.ruling}</b><button className="btn primary" onClick={next}>{answered === s.file.questions.length ? "판결실로" : "다음 심문"} →</button></div>
          : <form onSubmit={e => { e.preventDefault(); void submit(); }} onKeyDown={e => {
            if (e.ctrlKey && e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault(); if (!e.repeat && !busy && (presenting ? selected : text.trim())) e.currentTarget.requestSubmit();
            }
          }}>
            <label className="field-title" htmlFor={presenting ? undefined : "answer"}>{presenting ? "제시할 증거" : activeTurn ? "추궁에 대한 답변" : "변호인 답변"}</label>
            {presenting ? <div className="pick-note">{selected ? `▣ ${activeExhibit?.title}` : "근거 코드 탭에서 증거를 비교한 뒤 법정에 제시하세요."}</div>
              : <textarea id="answer" rows={3} disabled={busy} required placeholder="근거를 들어 답변하세요…" value={text} onChange={e => setText(e.target.value)} onFocus={() => setDefending(true)} onBlur={() => setDefending(false)}/>}
            <button className={`btn ${presenting ? "red" : "primary"}`} aria-keyshortcuts="Control+Enter" disabled={busy || (presenting ? !selected : !text.trim())}>{busy ? "심리 중…" : presenting ? "이의 있음!" : "답변 제출"} <Icon name="gavel" size={16}/>{!presenting && <kbd>Ctrl+Enter</kbd>}</button>
          </form>}
        {error && <p className="error" role="alert">{error}</p>}
      </div></section>
      <aside className="paper workbench"><div className="panel-head"><Icon name="record"/><h2>증거 · 학습 기록대</h2><small>WORKBENCH</small></div>
        <div role="tablist" aria-label="법정 기록대" className="work-tabs">{tabs.map((name,i) => <button key={name} id={`tab-${i}`} role="tab" aria-controls="work-panel" aria-selected={tab === name} tabIndex={tab === name ? 0 : -1}
          onClick={() => setTab(name)} onKeyDown={ev => {
            const j = ev.key === "ArrowRight" ? (i+1)%3 : ev.key === "ArrowLeft" ? (i+2)%3 : ev.key === "Home" ? 0 : ev.key === "End" ? 2 : -1;
            if (j >= 0) { ev.preventDefault(); setTab(tabs[j]); document.getElementById(`tab-${j}`)?.focus(); }
          }}>{name}</button>)}</div>
        <div className="work-body" role="tabpanel" tabIndex={0} id="work-panel" aria-labelledby={`tab-${tabs.indexOf(tab)}`}>
          {tab === "근거 코드" && <><div className="kicker">EXHIBITS / {String(s.file.evidence.length).padStart(2,"0")}</div>
            <div className="exhibit-pills" role="group" aria-label="근거 코드 선택">{s.file.evidence.map(e => <button key={e.id} aria-pressed={e.id === activeExhibit?.id} title={e.title} onClick={() => setSelected(e.id)}>
              {e.id}{reveal && q.evidenceId === e.id && <small>관련 증거</small>}{reveal && reaction?.verdict.citedEvidenceId === e.id && <small>검사 인용</small>}</button>)}</div>
            {activeExhibit ? <><div className="work-subhead"><h3>{activeExhibit.title}</h3><button className="text-control" onClick={() => dialog.current?.showModal()}>큰 창으로 보기</button></div>
              <CodeExhibit e={activeExhibit} caseId={s.id} allowExpand/>
              {presenting && !response && <button className="btn red wide" disabled={busy} onClick={() => submit(activeExhibit.id)}>이 증거를 법정에 제시하기 <Icon name="gavel"/></button>}</>
              : <p className="work-notice">증거 번호를 선택해 내용을 확인하세요. 검사의 주장과 다른 부분을 찾아봅시다.</p>}
            {intensity === "gentle" && reveal && <section className="quick-guide"><h3>핵심 클래스·심볼 요약</h3><SymbolChipList symbols={q.studyGuide?.symbols ?? []}/>
              <button className="text-control" onClick={() => { setTab("학습 해설"); document.getElementById("tab-1")?.focus(); }}>상세 코드 해설 열기 →</button></section>}</>}
          {tab === "학습 해설" && (guideUnlocked ? <>{response && <b className="guide-stamp">✓ 답변 제출 완료 · 학습 해설 공개</b>}
            <StudyGuideCard guide={q.studyGuide} explanation={q.explanation} hint={q.hint} showHint={intensity === "gentle" || s.intake.mode === "mentor"}/></>
            : <section className="work-notice"><h3>학습 해설 공개 시점</h3><p>{intensity === "strict" ? "판결문에서 전체 코드 해설이 공개됩니다." : intensity === "gentle" ? "먼저 명세와 구현을 비교해 증거를 제시하세요. 제출하면 코드 해설을 볼 수 있습니다." : "답변을 제출하면 전체 코드 해설이 공개됩니다."}</p>
              {hint && <div className="mentor-feedback"><strong>조수 메모</strong><p>{q.hint}</p></div>}</section>)}
          {tab === "심문 조서" && (s.turns.length ? <ol className="transcript">{s.turns.map(t => <li key={t.questionId}><h3>{t.questionId} · {s.file.questions.find(item => item.id === t.questionId)?.prompt}</h3>
            {t.attempts.map((a,i) => <section key={i}><b className={`badge ${a.verdict.ruling}`}>{a.verdict.ruling}</b> <strong>{i ? `추궁 ${i}` : "최초 진술"}</strong><p>변호인 · {a.text || a.evidenceId}</p><p>검사 · {a.verdict.message}</p>
              {a.verdict.followUpQuestion && <p>추궁 · {a.verdict.followUpQuestion}</p>}{a.verdict.assistantExplanation && <p className="mentor-feedback">조수 · {a.verdict.assistantExplanation}</p>}</section>)}</li>)}</ol>
            : <p className="work-notice">아직 제출한 진술이 없습니다. 첫 답변을 제출하면 조서가 시작됩니다.</p>)}
        </div></aside></div>
    <dialog ref={dialog} aria-labelledby="exhibit-dialog-title" className="evidence-modal" onClick={e => { if(e.target === dialog.current) dialog.current?.close(); }}><div className="modal-inside">
      <div className="panel-head"><Icon name="file"/><h2 id="exhibit-dialog-title">{activeExhibit?.id} · {activeExhibit?.title}</h2><button autoFocus aria-label="증거 기록 닫기" onClick={() => dialog.current?.close()}>닫기 ×</button></div>
      {activeExhibit && <div className="sheet-body"><CodeExhibit e={activeExhibit} caseId={s.id} allowExpand/></div>}
    </div></dialog></>;
}
