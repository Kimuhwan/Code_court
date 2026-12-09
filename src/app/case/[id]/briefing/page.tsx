import Link from "next/link";
import { loadCase } from "@/lib/load-case";
import type { CaseContext } from "@/lib/api";
import { axes, resolveIntensity, type Axis } from "@/types/case";
import { GithubBadge, Heading } from "@/components/shared";
import { CodeExhibit } from "@/components/code-exhibit";
import { PartScopeNote } from "@/components/part-scope-note";
import { IntensityBadge, SymbolChipList } from "@/components/study-guide";
import { CourthouseArt, Icon } from "@/components/art";

export default async function Briefing(ctx: CaseContext) {
  const s = await loadCase(ctx);
  const intensity = resolveIntensity(s.intake);
  const symbols = new Map(s.file.questions.flatMap(q => (q.studyGuide?.symbols ?? []).map(note => [`${note.kind}:${note.name}`, note] as const)));
  return <><Heading step={2} en="CASE BRIEFING" title="사건 브리핑" note="공소 사실과 증거 기록을 확인한 뒤 심문을 시작하세요."/>
    <section className="demo-poster case-dossier"><div className="poster-copy"><div className="poster-tag"><span>{s.engine === "codex" ? "CODEX CLI" : "DEMO"}</span><b>CASE DOSSIER / {s.id.slice(0,6).toUpperCase()}</b></div>
      <h2>{s.file.title}</h2><p>{s.file.summary}</p><div className="micro-line">{s.intake.mode === "mentor" ? "멘토 모드" : "실전 면접"}　·　심문 {s.file.questions.length}건　·　증거 {s.file.evidence.length}건</div>
      <IntensityBadge intensity={intensity}/>{s.intake.githubRepo && <GithubBadge repo={s.intake.githubRepo}/>}
    </div><div className="poster-art"><CourthouseArt/><span>공소 기록　·　DISTRICT COURT ARCHIVES</span></div></section>
    <PartScopeNote partScope={s.intake.partScope}/>
    <div className="desk-grid"><section className="paper"><div className="panel-head"><Icon name="folder"/><h2>증거 목록</h2><small>EVIDENCE</small></div>
      <div className="sheet-body">{s.file.evidence.map((e,i) => <details key={e.id} open={i === 0} className="evidence-card"><summary><span className="code-tag">{e.id}</span><strong>{e.title}</strong><small>{e.kind === "diff" ? "변경분" : e.kind === "spec" ? "명세" : "코드"}</small></summary><CodeExhibit e={e} caseId={s.id} allowExpand/></details>)}</div></section>
      <aside className="side-stack"><section className="paper"><div className="panel-head"><Icon name="scale"/><h2>심문 쟁점</h2><small>04 AXES</small></div><div className="sheet-body">
        {(Object.keys(axes) as Axis[]).map((axis,i) => <div className="axis-row" key={axis}><em>0{i+1}</em><div><b>{axes[axis].name}</b><p>{axes[axis].detail}</p></div><small>{s.file.questions.filter(q=>q.axis===axis).length}문항</small></div>)}
      </div></section><Link className="btn primary wide" href={`/case/${s.id}/court`}>개정하기 <Icon name="gavel"/></Link>
      {intensity === "gentle" && <section className="paper"><div className="panel-head"><h2>사전 학습 가이드 — 핵심 클래스·심볼 지도</h2></div><div className="sheet-body"><SymbolChipList symbols={[...symbols.values()]}/></div></section>}</aside>
    </div>{s.intake.projectPath && <details className="paper intake-note"><summary>접수한 프로젝트 설정</summary><p>{s.intake.projectPath} · {s.intake.scopes.join(", ")} · Git diff {s.intake.includeDiff ? "포함" : "제외"}</p><pre>{s.intake.spec || "첨부 명세 없음"}</pre><small>{s.engine === "mock" ? "모의 사건 · 실제 프로젝트 분석은 수행하지 않았습니다." : "Codex 프로젝트 분석"}</small></details>}</>;
}
