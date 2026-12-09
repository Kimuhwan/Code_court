"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { demoIntake } from "@/lib/seed";
import { intensities, resolveIntensity, type CaseEntry, type CaseSession, type Intake, type Intensity } from "@/types/case";
import { IntensityBadge } from "./study-guide";
import { PartScopeNote } from "./part-scope-note";
import type { PartPdf } from "./part-pdf";
import { Icon } from "./art";
import { GithubBadge, Heading, post } from "./shared";

type CliStatus = { codexAvailable: boolean; codexVersion: string | null };
type Workspace = { projectPath: string; folders: { path: string; fileCount: number }[]; totalFiles: number;
  languages: { extension: string; fileCount: number }[]; hasGit: boolean };
type GhLogin = { status: "idle" | "pending" | "success" | "error"; userCode: string | null; verificationUri: string | null; error: string | null };
type GhStatus = { ghInstalled: boolean; ghAuthenticated: boolean; ghUser: string | null; login: GhLogin };
type Credential = { token: string; username: string };
function githubAccess(user: string | null, credential: Credential | null) {
  return credential ? { token: credential.token } : user ? { cliUser: user } : {};
}
type Source = "github" | "local";
type Repo = { fullName: string; description: string | null; language: string | null; private: boolean; stargazersCount: number };
type Acquisition = { workspace: Workspace; fullName?: string; branch?: string; commitSha?: string; readmePath?: string | null; autoSpec?: string };
type PartDocument =
  | { kind: "attachment"; name: string }
  | { kind: "text"; name: string; text: string }
  | { kind: "pdf"; name: string; pdf: PartPdf; first: string; last: string };
const stages = [
  ["출처", "사건 출처 선택", "SOURCE", "어느 현장으로 갈까요? 저장소나 로컬 폴더에서 증거를 확보하세요."],
  ["범위·명세", "분석 범위 & 명세", "EXHIBITS", "조사할 폴더를 골라 주세요. 명세가 있다면 코드와 대조할 수 있어요."],
  ["심문 강도", "심문 강도 & 방식 선택", "COUNSEL", "코드를 함께 읽을까요, 혼자 변론할까요? 질문의 깊이와 해설을 볼 시점을 선택하세요."],
  ["개정 준비", "개정 준비 & 분석", "DOCKET", "사건 조서를 확인하세요. 분석이 끝나면 브리핑에서 만나요."],
] as const;
const levels = ["gentle", "standard", "strict"] as const;
const levelCards = {
  gentle: ["입문 학습", "defense/assistant", "+15/-3/-8"],
  standard: ["실전 심문", "prosecutor/confident", "+12/-6/-14"],
  strict: ["압박 심문", "prosecutor/objection", "+10/-10/-20"],
} satisfies Record<Intensity, [string, string, string]>;

async function analyze(intake: Intake, signal: AbortSignal, progress: (message: string) => void): Promise<CaseSession> {
  const res = await fetch("/api/cases/analyze", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(intake), signal });
  if (!res.ok) throw new Error((await res.json()).error);
  if (!res.body) throw new Error("분석 기록을 열 수 없습니다.");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error("사건 준비가 끝나기 전에 연결이 끊겼습니다.");
      buffer += value;
      let end: number;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const [event, data] = buffer.slice(0, end).split("\ndata: ");
        buffer = buffer.slice(end + 2);
        const payload = JSON.parse(data);
        if (event === "event: progress") progress(payload.message);
        else if (event === "event: complete") return payload;
        else if (event === "event: error") throw new Error(payload.message);
      }
    }
  } finally { reader.releaseLock(); }
}

function useGithubConnection() {
  const [gh, setGh] = useState<GhStatus | null>(null);
  const [{ credential, revision }, setAccess] = useState<{ credential: Credential | null; revision: number }>({ credential: null, revision: 0 });
  const [statusError, setStatusError] = useState("");
  const [check, setCheck] = useState(0);
  const pending = gh?.login.status === "pending" && !gh.ghAuthenticated;
  const initial = !gh;
  useEffect(() => {
    if (!initial && !pending) return;
    const controller = new AbortController();
    let timer: number;
    async function refresh() {
      try {
        const result = await probe<GhStatus>("/api/github", controller.signal);
        if (controller.signal.aborted) return;
        setGh(result); setStatusError("");
        if (!result.ghAuthenticated && result.login.status === "pending") timer = window.setTimeout(refresh, 2000);
      } catch {
        if (!controller.signal.aborted) setStatusError("GitHub 연결 상태를 확인할 수 없습니다.");
      }
    }
    if (pending) timer = window.setTimeout(refresh, 2000);
    else void refresh();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [initial, pending, check]);
  function updateLogin(login: GhLogin) { setStatusError(""); setGh(previous => previous && { ...previous, login }); }
  const user = credential?.username ?? (gh?.ghAuthenticated ? gh.ghUser : null);
  return { gh, credential, user, accessKey: `${revision}:${user ?? ""}`, updateLogin, statusError, retry: () => setCheck(c => c + 1),
    setCredential: (next: Credential | null) => setAccess(previous => ({ credential: next, revision: previous.revision + 1 })) };
}
type Connection = ReturnType<typeof useGithubConnection>;

export function GithubConnection({ connection }: { connection: Connection }) {
  const { gh, credential, user } = connection;
  const [showPat, setShowPat] = useState(false), [draft, setDraft] = useState("");
  const [working, setWorking] = useState(false), [error, setError] = useState(""), [copied, setCopied] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function connect(action: "login" | "cancel-login" | "verify-token") {
    request.current?.abort();
    const abort = new AbortController();
    request.current = abort;
    setWorking(true); setError(""); setCopied(false);
    try {
      if (action === "verify-token") {
        const token = draft.trim();
        const { username } = await post<{ username: string }>("/api/github", { action, token }, abort.signal);
        abort.signal.throwIfAborted();
        connection.setCredential({ username, token }); setDraft(""); setShowPat(false);
      } else {
        const result = await post<Pick<GhLogin,"status"> & Partial<GhLogin>>("/api/github", { action }, abort.signal);
        abort.signal.throwIfAborted();
        connection.updateLogin({ userCode: null, verificationUri: null, error: null, ...result });
      }
    } catch (e) { if (!abort.signal.aborted) setError((e as Error).message); } finally { if (!abort.signal.aborted) setWorking(false); }
  }
  const login = gh?.login;
  return <section className="connect-card" aria-labelledby="connect-title">
    <div className="kicker">01 / ACCESS PASS</div><h3 id="connect-title"><Icon name="github"/> GitHub 계정 연결</h3>
    {user ? <div className="connect-actions"><strong className="connected-pass">현재 계정 · @{user} · {credential ? "이 탭의 PAT" : "이 컴퓨터의 GitHub CLI"}</strong>
      {credential && <button className="text-control" disabled={working} onClick={() => connection.setCredential(null)}>
        {gh?.ghUser ? `PAT 해제 · CLI @${gh.ghUser}로 돌아가기` : "PAT 해제"}</button>}</div>
    : login?.status === "pending" ? <div className="device-pass"><div className="kicker">GITHUB / DEVICE AUTH</div>
      <p>GitHub 인증 페이지에 아래 일회용 코드를 입력하세요.</p><strong className="device-code">{login.userCode}</strong>
      <div className="connect-actions"><button className="btn" disabled={!login.userCode} onClick={async () => {
        try { await navigator.clipboard.writeText(login.userCode!); setCopied(true); } catch { setError("복사하지 못했습니다. 위 코드를 직접 입력하세요."); }
      }}>{copied ? "복사 완료 ✓" : "코드 복사"}</button><a className="btn gold" href="https://github.com/login/device" target="_blank" rel="noreferrer">github.com/login/device 열기 ↗</a>
      <button className="text-control" disabled={working} onClick={() => connect("cancel-login")}>취소</button></div><p role="status">GitHub 승인 대기 중…</p></div>
    : <><p>현재 공개 저장소만 사용할 수 있습니다. 계정을 연결하면 권한이 있는 비공개 저장소도 선택할 수 있습니다.</p>
      {gh?.ghInstalled && <button disabled={working} className="btn" onClick={() => connect("login")}>이 컴퓨터의 GitHub CLI에 로그인</button>}</>}
    {(user || login?.status !== "pending") && <>
      <p>다른 사람의 컴퓨터에서는 내 PAT를 사용하세요. 이 컴퓨터의 CLI 로그인은 바뀌지 않습니다.</p>
      <p>이 탭을 새로고침하거나 새 사건 접수를 떠나면 앱은 PAT를 잊습니다. 토큰 자체는 GitHub에서 만료되거나 폐기될 때까지 유효합니다. 저장소 사본과 사건 기록은 컴퓨터에 남습니다.</p>
      <button className="text-control" disabled={working} aria-expanded={showPat} onClick={() => { setShowPat(!showPat); setDraft(""); setError(""); }}>
        {showPat ? "입력 닫기" : user ? "다른 계정의 PAT로 전환" : "토큰(PAT)으로 연결"}</button>
      {showPat && <div className="token-form"><label htmlFor="gh-token">개인 액세스 토큰</label>
        <div className="path-field"><input type="password" id="gh-token" autoComplete="off" spellCheck={false} disabled={working} value={draft} onChange={e => setDraft(e.target.value)}/>
        <button className="btn primary" disabled={working || !draft.trim()} onClick={() => connect("verify-token")}>토큰 연결</button></div>
        <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">토큰 발급 ↗</a> · 대상 저장소의 콘텐츠 읽기 권한이 필요합니다.</div>}</>}
    {working && <p role="status">GitHub에 요청하고 있습니다…</p>}
    {connection.statusError && <p role="alert">{connection.statusError} <button className="text-control" onClick={connection.retry}>다시 확인</button></p>}
    {(error || (!user && login?.error)) && <p className="error" role="alert">{error || login?.error}</p>}
  </section>;
}

function RepoBrowser({ connection, select, selected }: { connection: Connection; select: (repo: string) => void; selected?: string }) {
  const [owner, setOwner] = useState(""), [query, setQuery] = useState({ owner: "" });
  const [keyword, setKeyword] = useState(""), [visibility, setVisibility] = useState("all");
  const [repos, setRepos] = useState<Repo[] | null>(null), [error, setError] = useState("");
  const { user, credential } = connection;
  useEffect(() => {
    if (!user && !query.owner) return;
    const c = new AbortController();
    setError(""); setRepos(null);
    void post<{ repos: Repo[] }>("/api/github", { action: "list", username: query.owner || undefined, ...githubAccess(user, credential) }, c.signal)
      .then(result => { if (!c.signal.aborted) setRepos(result.repos); })
      .catch(e => { if (!c.signal.aborted) setError((e as Error).message); });
    return () => c.abort();
  }, [query, user, credential]);
  function search(name: string) { setKeyword(""); setVisibility("all"); setQuery({ owner: name }); }
  const privateCount = repos?.filter(r => r.private).length ?? 0;
  const filtered = repos?.filter(r => (visibility === "all" || (visibility === "private") === r.private)
    && [r.fullName, r.description, r.language].some(value => value?.toLowerCase().includes(keyword.trim().toLowerCase())));
  return <section className="repo-browser" aria-labelledby="browser-title"><div className="kicker">02 / REPOSITORY INDEX</div>
    <h3 id="browser-title">{query.owner ? `@${query.owner}의 저장소` : user ? `@${user}의 저장소` : "저장소 찾기"}</h3>
    <form className="owner-search" onSubmit={e => { e.preventDefault(); search(owner.trim()); }}><label htmlFor="gh-user">다른 사용자/조직 조회</label>
      <div className="path-field"><input id="gh-user" value={owner} onChange={e => setOwner(e.target.value)} placeholder="GitHub 사용자 또는 조직 이름"/>
      <button className="btn" disabled={!owner.trim()}>조회</button></div></form>
    {query.owner && user && <button className="text-control" onClick={() => { setOwner(""); search(""); }}>← 내 저장소</button>}
    {(user || query.owner) && <><div className="browser-tools"><label>목록 내 검색<input type="search" placeholder="이름, 설명, 언어" value={keyword} onChange={e => setKeyword(e.target.value)}/></label>
      <button className="btn" onClick={() => setQuery({ ...query })}>새로고침</button></div>
      {error ? <p className="error" role="alert">{error}</p> : !repos ? <p role="status">저장소 목록을 조회하고 있습니다…</p> : <>
        <div className="filter-pills" role="group" aria-label="공개 범위">{([["all","전체",repos.length],["private","비공개",privateCount],["public","공개",repos.length-privateCount]] as const).map(([id,label,count]) =>
          <button key={id} aria-pressed={id === visibility} onClick={() => setVisibility(id)}>{label} ({count})</button>)}</div>
        {filtered?.length ? <ul className="repo-list">{filtered.map(r => <li key={r.fullName}><button aria-pressed={selected === r.fullName} onClick={() => select(r.fullName)}>
          <strong>{r.fullName}</strong><span className="repo-meta"><b className={r.private ? "private" : ""}>{r.private ? "비공개" : "공개"}</b>{r.language || "언어 미지정"} · ★ {r.stargazersCount}</span>
          <span>{r.description || "설명 없음"}</span></button></li>)}</ul> : <p role="status">{repos.length ? "조건에 맞는 저장소가 없습니다." : "표시할 저장소가 없습니다."}</p>}
      </>}</>}
  </section>;
}

function openingPath(s: CaseSession) {
  return `/case/${s.id}/briefing`;
}

function IntakeWizard({ onTitle, cli, connection, source, setSource }: { onTitle: () => void; cli: CliStatus | "error" | null; connection: Connection;
  source: Source; setSource: (source: Source) => void }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<Intake>({ ...demoIntake, intensity: "gentle", mode: "mentor" });
  const intensity = resolveIntensity(form);
  const [acquired, setAcquired] = useState<Acquisition | null>(null);
  const [repoUrl, setRepoUrl] = useState(""), [branch, setBranch] = useState(""), [localPath, setLocalPath] = useState("");
  const [busy, setBusy] = useState<"scan" | "analyze" | "upload" | null>(null);
  const [progress, setProgress] = useState<string[]>([]);
  const controller = useRef<AbortController | null>(null);
  const [error, setError] = useState("");
  const [filename, setFilename] = useState("");
  const [partDocument, setPartDocument] = useState<PartDocument | null>(null);
  const partSource = useRef<HTMLTextAreaElement>(null);
  const pdf = partDocument?.kind === "pdf" ? partDocument.pdf : null;
  const unfinishedPart = !!partDocument && !form.partScope?.trim();
  const stepTitle = useRef<HTMLHeadingElement>(null);
  const loot = useRef<HTMLDivElement>(null);
  const scan = acquired?.workspace;
  const field = <K extends keyof Intake>(key: K, value: Intake[K]) => setForm(f => ({ ...f, [key]: value }));
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => () => { if (pdf) void pdf.close(); }, [pdf]);
  useEffect(() => { stepTitle.current?.focus({ preventScroll: true }); }, [step]);
  useEffect(() => { if (acquired) loot.current?.focus(); }, [acquired]);
  function clearPart() { setPartDocument(null); field("partScope", undefined); }
  async function loadPart(file: File) {
    const abort = new AbortController();
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    controller.current = abort;
    setPartDocument({ kind: "attachment", name: file.name });
    field("partScope", undefined); setBusy("upload"); setError("");
    try {
      if (isPdf) {
        const { openPartPdf } = await import("./part-pdf");
        const pdf = await openPartPdf(file);
        if (abort.signal.aborted) { await pdf.close(); return; }
        setPartDocument({ kind: "pdf", name: file.name, pdf, first: "1", last: "1" });
      } else {
        const text = await file.text();
        if (!abort.signal.aborted) setPartDocument({ kind: "text", name: file.name, text });
      }
    } catch (e) {
      if (!abort.signal.aborted) setError(`${isPdf && e instanceof Error ? e.message : "담당 문서를 열지 못했습니다."} 담당 내용을 직접 붙여넣을 수도 있습니다.`);
    } finally { if (!abort.signal.aborted) setBusy(null); }
  }
  async function extractPart() {
    if (partDocument?.kind !== "pdf") return;
    const first = Number(partDocument.first), last = Number(partDocument.last);
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first || last > partDocument.pdf.pageCount) {
      setError(`1쪽부터 ${partDocument.pdf.pageCount}쪽 사이의 시작 쪽과 끝 쪽을 순서대로 입력하세요.`); return;
    }
    field("partScope", undefined); setError(""); setBusy("upload");
    try {
      const text = await partDocument.pdf.readPages(first, last);
      if (text.trim()) field("partScope", text);
      else setError("선택한 쪽에 텍스트가 없습니다. 스캔본은 글자를 인식할 수 없으니 담당 내용을 직접 붙여넣어 주세요.");
    } catch (e) { setError(`${e instanceof Error ? e.message : "선택한 쪽을 읽지 못했습니다."} 담당 내용을 직접 붙여넣을 수도 있습니다.`); }
    finally { setBusy(null); }
  }
  function invalidate() { setAcquired(null); setError(""); setFilename(""); clearPart(); }
  async function acquire(repo = repoUrl, ref = branch) {
    invalidate();
    const abort = new AbortController();
    controller.current?.abort();
    controller.current = abort;
    setBusy("scan"); setError("");
    try {
      const result = source === "github" ? await post<Acquisition>("/api/github", { action: "fetch", repoUrl: repo.trim(), branch: ref.trim() || undefined, ...githubAccess(connection.user, connection.credential) }, abort.signal)
        : { workspace: await post<Workspace>("/api/workspace", { projectPath: localPath.trim() }, abort.signal) };
      abort.signal.throwIfAborted();
      setAcquired(result);
      setForm(f => ({ ...f, scopes: ["."], includeDiff: false, projectPath: result.workspace.projectPath, githubRepo: result.fullName, spec: result.autoSpec || "" }));
    } catch (e) { if (!abort.signal.aborted) setError((e as Error).message); } finally { if (!abort.signal.aborted) setBusy(null); }
  }
  async function launch() {
    setError(""); setBusy("analyze");
    const abort = new AbortController();
    controller.current = abort;
    setProgress(["법정 서기가 사건 기록을 펼치고 있습니다…"]);
    try {
      const s = await analyze({ ...form, partScope: form.partScope?.trim() ? form.partScope : undefined }, abort.signal, message => setProgress(log => [...log, message]));
      abort.signal.throwIfAborted();
      router.push(openingPath(s));
    } catch (e) {
      if (!abort.signal.aborted) setError((e as Error).message);
      setBusy(null);
    } finally { controller.current = null; }
  }
  const noCodex = cli && cli !== "error" && !cli.codexAvailable;
  return <><Heading step={1} en="REGISTRY OFFICE" title="새 사건 접수" note="현장에서 확보한 코드와 명세를 한 권의 사건 기록으로 만듭니다."/>
    <section className="paper wizard">
      <ol className="setup-rail" aria-label="사건 접수 단계">{stages.map(([name], i) => <li key={name} aria-current={step === i ? "step" : undefined} className={i < step ? "complete" : ""}><b>0{i+1}</b> {name}</li>)}</ol>
      <div className="wizard-sheet">
        <div className="wizard-head"><div><div className="kicker">CASE SETUP / 0{step+1}　—　{stages[step][2]}</div><h2 tabIndex={-1} ref={stepTitle}>{stages[step][1]}</h2></div><button className="text-control" disabled={!!busy} onClick={onTitle}>← 타이틀로</button></div>
        <div className="clerk-tip"><img src="/sprites/defense/assistant.png" alt=""/><p><b>변호인 조수</b>{stages[step][3]}</p></div>
        <div className="setup-fields">
        {step === 0 && <>
            <fieldset className="source-choices" disabled={!!busy}><legend className="sr-only">사건 출처</legend>{(["github", "local"] as const).map(src => <label key={src}><input type="radio" name="source" checked={source === src} onChange={() => setSource(src)}/>
              <Icon name={src === "github" ? "github" : "folder"} size={18}/>{src === "github" ? "GitHub 저장소 자동 불러오기" : "로컬 프로젝트 폴더"}</label>)}</fieldset>
            {source === "github" && (connection.gh || connection.statusError ? <GithubConnection connection={connection}/> : <p role="status">이 컴퓨터의 GitHub CLI 계정을 확인하고 있습니다…</p>)}
        </>}
        <fieldset disabled={!!busy || (source === "github" && !connection.gh && !connection.statusError)} className="setup-fields">
          {step === 0 && <>
            {source === "github" ? <>
              <RepoBrowser connection={connection} selected={acquired?.fullName} select={repo => { setRepoUrl(repo); setBranch(""); void acquire(repo, ""); }}/>
              <div className="kicker">03 / 직접 입력</div>
              <div className="repo-fields"><label>저장소 주소<input placeholder="owner/repo 또는 GitHub URL" value={repoUrl} onChange={e => { setRepoUrl(e.target.value); invalidate(); }}/></label>
                <label>브랜치 <small>선택</small><input placeholder="기본 브랜치" value={branch} onChange={e => { setBranch(e.target.value); invalidate(); }}/></label></div>
            </> : <label>프로젝트 경로<input placeholder="예: C:\projects\my-shop" value={localPath} onChange={e => { setLocalPath(e.target.value); invalidate(); }}/></label>}
            <button className="btn primary" disabled={!(source === "github" ? repoUrl : localPath).trim()} onClick={() => acquire()}><Icon name="folder" size={16}/>{source === "github" ? "저장소 불러오기" : "폴더 스캔"}</button>
            {busy === "scan" && <p className="court-wait" role="status">현장 증거를 확보하고 있습니다…</p>}
            {scan && acquired && <div className="loot" ref={loot} tabIndex={-1} role="status"><Icon name="record" size={28}/><div><small>EXHIBIT ACQUIRED</small><h3>증거 확보 완료</h3><p>파일 {scan.totalFiles}개 · {scan.languages.slice(0,4).map(l => `${l.extension} (${l.fileCount})`).join(" / ") || "감지된 언어 없음"}</p>
              {acquired.fullName && <p>{acquired.fullName} · {acquired.branch} @ {acquired.commitSha?.slice(0,7)}</p>}
              {acquired.autoSpec && <b className="badge">README 자동 확보</b>}</div></div>}
          </>}
          {step === 1 && scan && <>
            <fieldset><legend className="field-title">조사할 폴더</legend><div className="scope-list">
              {[{ path: ".", fileCount: scan.totalFiles }, ...scan.folders].map(({ path, fileCount }) => <label key={path}><input type="checkbox" checked={form.scopes.includes(path)} onChange={e => field("scopes", e.target.checked ? path === "." ? ["."] : [...form.scopes.filter(p => p !== "."), path] : form.scopes.filter(p => p !== path))}/>{path === "." ? "전체 프로젝트" : path}<small>{fileCount}개</small></label>)}
            </div></fieldset><label className="check"><input type="checkbox" disabled={!scan.hasGit} checked={form.includeDiff} onChange={e => field("includeDiff", e.target.checked)}/>Git diff 포함 {!scan.hasGit && "· Git 저장소 아님"}</label>
            <div className="field-line"><label className="field-title" htmlFor="spec">명세 자료 <small>선택</small></label><label className="upload">↑ {filename || "파일 불러오기"}<input type="file" accept=".txt,.md,.json,.yaml,.yml,text/plain" onChange={async e => {
              const f = e.target.files?.[0]; if (!f) return; setBusy("upload"); setError("");
              try { field("spec", await f.text()); setFilename(f.name); } catch { setError("파일을 읽지 못했습니다."); } finally { setBusy(null); }
            }}/></label></div>
            {acquired?.autoSpec && !filename && <p className="spec-origin">초안 출처 · {acquired.readmePath} 자동 추출</p>}
            <textarea id="spec" rows={6} placeholder="프로젝트 요구사항 또는 명세를 입력하세요." value={form.spec} onChange={e => field("spec", e.target.value)}/>
            <fieldset className="setup-fields"><legend className="field-title">담당 파트 문서/범위 <small>선택</small></legend>
              <div className="field-line"><p>문서 전체가 아닌 내 담당 내용만 분석에 보냅니다.</p>
                <label className="upload">담당 문서 불러오기<input type="file" accept=".txt,.md,.markdown,.pdf,text/plain,text/markdown,application/pdf" onChange={e => {
                  const file = e.currentTarget.files?.[0]; if (!file) return;
                  e.currentTarget.value = ""; void loadPart(file);
                }}/></label></div>
              <p>TXT·Markdown은 문장을, PDF는 담당 쪽을 선택하세요. 암호가 걸린 PDF는 잠금을 해제한 파일을 사용하세요.</p>
              {partDocument?.kind === "attachment" && <p role="status">첨부 문서 · {partDocument.name}</p>}
              {partDocument?.kind === "pdf" && <><p>{partDocument.name} · 전체 {partDocument.pdf.pageCount}쪽</p>
                <div className="repo-fields">{(["first", "last"] as const).map(key => <label key={key}>{key === "first" ? "시작 쪽" : "끝 쪽"}
                  <input type="number" min={1} max={partDocument.pdf.pageCount} value={partDocument[key]} onChange={e => {
                    setPartDocument({ ...partDocument, [key]: e.target.value }); field("partScope", undefined); setError("");
                  }}/></label>)}</div>
                <button type="button" className="btn justify-self-start" onClick={extractPart}>선택한 쪽의 텍스트 가져오기</button></>}
              {partDocument?.kind === "text" && <><label htmlFor="part-source">원문 · {partDocument.name}</label>
                <textarea id="part-source" ref={partSource} rows={7} readOnly value={partDocument.text}/>
                <button className="btn justify-self-start" type="button" onClick={() => {
                  const source = partSource.current;
                  const excerpt = source?.value.slice(source.selectionStart, source.selectionEnd);
                  if (!excerpt?.trim()) { field("partScope", undefined); setError("원문에서 담당 문장을 먼저 선택하세요."); source?.focus(); return; }
                  field("partScope", excerpt); setError("");
                }}>선택한 문장을 범위로 사용</button></>}
              <label htmlFor="part-scope">분석에 보낼 담당 범위</label>
              <textarea id="part-scope" rows={4} placeholder="담당 내용을 붙여넣거나 선택한 문장을 수정하세요." value={form.partScope ?? ""} onChange={e => { field("partScope", e.target.value); setError(""); }}/>
              {unfinishedPart && <p>다음 단계로 가려면 담당 범위를 입력하세요. 범위 없이 진행하려면 첨부 문서를 지우세요.</p>}
              {(partDocument || form.partScope) && <button type="button" className="text-control justify-self-start" onClick={() => { clearPart(); setError(""); }}>담당 문서와 범위 지우기</button>}
            </fieldset>
          </>}
          {step === 2 && <><fieldset className="mode-cards intensity-cards"><legend className="sr-only">심문 강도</legend>{levels.map(level => <label key={level}><span className="portrait"><img src={`/sprites/${levelCards[level][1]}.png`} alt=""/></span>
            <span className="mode-copy"><IntensityBadge intensity={level}/><strong><input type="radio" name="intensity" checked={intensity === level} onChange={() => setForm(f => ({ ...f, intensity: level, mode: intensities[level].defaultMode }))}/>{levelCards[level][0]}</strong>
              <span>{intensities[level].summary}</span><span className="level-features">{intensities[level].features.map(feature => <span key={feature}>✓ {feature}</span>)}</span>
              <small>신뢰도 · 통과 / 추궁 / 이의<br/><b>{levelCards[level][2]}</b></small></span></label>)}</fieldset>
            {intensity === "standard" && <label className="check"><input type="checkbox" checked={form.mode === "mentor"} onChange={e => field("mode", e.target.checked ? "mentor" : "interview")}/>조수 메모(힌트) 허용</label>}</>}
          {step === 3 && <><dl className="dossier-list">{[["사건 출처", form.githubRepo || form.projectPath], ["조사 범위", form.scopes.join(", ") + (form.includeDiff ? " + Git diff" : "")], ["첨부 명세", `${form.spec.length}자`], ["심문 강도", intensities[intensity].name], ["힌트", form.mode === "mentor" ? "조수 메모 허용" : "사용 안 함"], ["학습 해설", intensity === "gentle" ? "심문 중 열람 · 증거 제시 문항은 제출 후" : intensity === "standard" ? "답변 제출 후 공개" : "판결문에서 공개"]].map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
            {form.partScope?.trim() ? <PartScopeNote partScope={form.partScope}/> : <p>담당 파트 범위 · 지정하지 않음</p>}
            {noCodex && <p className="error">분석하려면 Codex CLI가 필요합니다. 타이틀에서 데모 사건을 체험할 수 있습니다.</p>}</>}
        </fieldset></div>
        {error && <p className="error" role="alert">{error}</p>}
        {busy === "analyze" ? <section className="prep-panel"><div className="prep-scene"><img src="/sprites/prosecutor/confident.png" alt=""/><span>◆ ON AIR</span></div><div className="kicker">COURT IN SESSION</div><h3>개정 준비 중</h3>
          <ol role="log" aria-label="사건 준비 상황">{progress.map((line,i) => <li key={i}>{line}</li>)}</ol><button className="btn gold" onClick={() => controller.current?.abort()}>준비 취소</button></section>
          : <div className="setup-nav"><button className="btn" disabled={!!busy || step === 0} onClick={() => { setError(""); setStep(step-1); }}>← 이전</button>
            {step < 3 ? <button className="btn gold" disabled={!!busy || !scan || (step === 1 && (!form.scopes.length || unfinishedPart))} onClick={() => { setError(""); setStep(step+1); }}>다음 ▸</button>
              : <button className="btn primary" disabled={!!busy || !!noCodex} onClick={launch}><Icon name="gavel"/> 분석 시작 · 개정 준비 ▸</button>}</div>}
      </div></section></>;
}

async function probe<T>(endpoint: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(endpoint, { signal, cache: "no-store" });
  if (!res.ok) throw new Error();
  return res.json();
}

export function IntakeDesk({ entries }: { entries: CaseEntry[] }) {
  const router = useRouter();
  const [view, setView] = useState<"title" | "wizard" | "archive">("title");
  const [source, setSource] = useState<Source>("github");
  const [intensity, setIntensity] = useState<Intensity>("gentle");
  const [busy, setBusy] = useState<"launch" | "delete" | null>(null), [error, setError] = useState("");
  const [cli, setCli] = useState<CliStatus | "error" | null>(null);
  const connection = useGithubConnection();
  useEffect(() => {
    const c = new AbortController();
    void probe<CliStatus>("/api/workspace", c.signal).then(setCli).catch(() => { if (!c.signal.aborted) setCli("error"); });
    return () => c.abort();
  }, []);
  async function launchDemo() {
    setBusy("launch"); setError("");
    try { router.push(openingPath(await post<CaseSession>("/api/cases", { demo: true, intensity }))); }
    catch(e) { setError((e as Error).message); setBusy(null); }
  }
  async function remove(entry: CaseEntry) {
    if (!window.confirm(`「${entry.title}」 사건 기록을 삭제하시겠습니까?`)) return;
    setBusy("delete"); setError("");
    try { const res = await fetch(`/api/cases/${entry.id}`, { method: "DELETE" }); if (!res.ok) throw new Error((await res.json()).error); router.refresh(); }
    catch(e) { setError((e as Error).message); } finally { setBusy(null); }
  }
  function open(next: typeof view) {
    if (view === "wizard" && connection.credential) connection.setCredential(null);
    setSource("github"); setError(""); setView(next);
  }
  if (view === "wizard") return <IntakeWizard key={source === "local" ? "local" : connection.accessKey}
    source={source} setSource={setSource} cli={cli} connection={connection} onTitle={() => open("title")}/>;
  if (view === "archive") return <><Heading step={1} en="CASE ARCHIVE" title="사건 기록함" note="진행 중인 심문을 이어가거나 종결된 사건의 판결문을 확인하세요."/>
    <section className="paper"><div className="panel-head"><Icon name="record"/><h2>보관 기록 · {entries.length}건</h2><button onClick={() => open("title")} disabled={!!busy}>← 타이틀로</button></div>
      {entries.length ? <ul className="saved-list">{entries.map(s => {
        return <li key={s.id}><Link href={`/case/${s.id}/${s.resumeAt}`}><small><b className="engine-tag">{s.engine === "codex" ? "CODEX" : "DEMO"}</b> FILE {s.id.slice(0,6).toUpperCase()} · {s.createdAt.slice(0,10)}</small><strong>{s.title} ↗</strong>
          <IntensityBadge intensity={resolveIntensity(s)}/>{s.githubRepo && <GithubBadge repo={s.githubRepo}/>}<span>{s.mode === "mentor" ? "멘토" : "실전"} · 심문 {s.answered}/{s.total}</span></Link>
          <button className="delete-case" disabled={!!busy} onClick={() => remove(s)} aria-label={`${s.title} 기록 삭제`}>삭제</button></li>;
      })}</ul>
        : <div className="empty"><span><Icon name="record" size={32}/></span><strong>아직 접수된 사건이 없습니다</strong><p>새 사건을 접수하면 이곳에서 이어갈 수 있습니다.</p></div>}</section>{error && <p className="error" role="alert">{error}</p>}</>;
  return <div className="title-screen">
    <div className="terminal-strip"><span><i className="live-dot"/> COURT TERMINAL <b>/ 01</b></span><span>형사 코드 법정　·　LOCAL EDITION</span></div>
    <section className="title-stage" aria-labelledby="game-title">
      <div className="cast" aria-hidden="true"><img className="cast-defense" src="/sprites/defense/idle.png" alt=""/><img className="cast-prosecutor" src="/sprites/prosecutor/confident.png" alt=""/></div>
      <div className="emblem"><span className="emblem-tag">◆　DISTRICT COURT　/　개정</span><h1 id="game-title"><span>CODE COURT</span>코드 법정</h1><p>코드는 증거다. 모순을 밝혀라.</p></div>
      <span className="stage-index">FIG. 01　/　법정 전경</span>
    </section>
    <div className="welcome-dialogue"><span className="speaker-name">법정 서기</span><p>변호인, 오늘은 어떤 사건을 맡으시겠습니까?</p><b aria-hidden="true">▼</b></div>
    <div className="menu-legend"><span>MAIN MENU</span><i/><b>◆ SELECT A FILE</b></div>
    <fieldset className="demo-levels" disabled={!!busy}><legend>데모 사건 · 심문 강도</legend>{levels.map(level => <label key={level}>
      <input type="radio" name="demo-intensity" checked={intensity === level} onChange={() => setIntensity(level)}/>Lv.{intensities[level].level} {levelCards[level][0]}</label>)}</fieldset>
    <div className="game-menu">{([
      ["새 사건 시작", "NEW CASE", "folder", () => open("wizard")],
      [busy === "launch" ? "사건 접수 중…" : "데모 사건 체험", "DEMO TRIAL", "gavel", launchDemo],
      ["사건 기록 이어하기", "CONTINUE", "record", () => open("archive")],
    ] as const).map(([label, en, icon, action], i) => <button key={en} disabled={!!busy} onClick={action}><small>0{i+1}　/　{en}</small><strong><i>▸</i>{label}</strong><span className="menu-mark">{i === 2 ? <b>{String(entries.length).padStart(2,"0")}</b> : <Icon name={icon}/>}</span></button>)}</div>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="system-hud"><span>SYS / 연결 상태</span><b>CODEX CLI · {!cli ? "확인 중" : cli === "error" ? "확인 실패" : cli.codexAvailable ? "READY" : "미감지"}</b>
      {connection.user ? <b className="connected-pass"><Icon name="github" size={16}/> @{connection.user} · {connection.credential ? "이 탭의 PAT" : "이 컴퓨터의 CLI"}</b>
      : <button className="hud-connect" disabled={!!busy} onClick={() => open("wizard")}><Icon name="github" size={16}/> GitHub 계정 연결 ▸</button>}</div>
  </div>;
}
