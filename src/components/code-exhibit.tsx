"use client";
import { useMemo, useState, type ReactNode } from "react";
import type { Evidence } from "@/types/case";
import type { loadEvidenceContext } from "@/lib/workspace/source-context";

type Context = Awaited<ReturnType<typeof loadEvidenceContext>>;
type ExhibitProps = { e: Evidence; caseId?: string; allowExpand?: boolean; compact?: boolean };
const contexts = new Map<string, Promise<Context>>();
const kindLabels = { code: "소스코드", diff: "Git 변경분", spec: "명세 문서" };
const languages: Record<string, string> = { ts: "TypeScript", js: "JavaScript", py: "Python", rs: "Rust", cs: "C#", md: "Markdown" };
const keywords = new Set(("abstract and as assert async await base bool boolean break byte case catch char class const continue crate def default defer del do double dyn elif else enum except export extends extern false False final finally float fn for foreach from func function go if implements impl import in instanceof int interface internal is lambda let long match mod module mut namespace native new None not null number object of or out override package pass private protected pub public raise readonly record ref return self Self short static string struct super switch synchronized this throw throws trait true True try type typeof undefined unsafe use using var virtual void where while with yield").split(" "));

export function tokenizeCode(lines: string[], kind: Evidence["kind"], markdown: boolean): ReactNode[][] {
  let block = false;
  return lines.map(line => {
    const whole = kind === "diff" && /^(?:[+-]|@@)/.test(line)
      ? (line.startsWith("+") ? "added" : line.startsWith("-") ? "removed" : "heading")
      : markdown && /^\s*(?:#{1,6}(?:\s|$)|(?:-{3,}|\*{3,}|_{3,})\s*$)/.test(line) ? "heading" : "";
    if (whole && !block) return [<span key="line" className={`tok-${whole}`}>{line}</span>];
    const parts: ReactNode[] = [];
    const tokens = /\/\/.*|#.*|\/\*|"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`(?:\\.|[^`\\])*`?|[A-Za-z_$][\w$]*|\b(?:0[xX][\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/g;
    let pos = 0;
    function add(text: string, style: string) {
      parts.push(<span key={parts.length} className={`tok-${style}`}>{text}</span>);
    }
    while (pos < line.length) {
      if (block) {
        const end = line.indexOf("*/", pos);
        add(line.slice(pos, end < 0 ? undefined : end + 2), "comment");
        if (end < 0) break;
        block = false; pos = end + 2; continue;
      }
      tokens.lastIndex = pos;
      const match = tokens.exec(line);
      if (!match) { parts.push(line.slice(pos)); break; }
      if (match.index > pos) parts.push(line.slice(pos, match.index));
      const word = match[0];
      pos = tokens.lastIndex;
      if (word === "/*") { block = true; add(word, "comment"); continue; }
      const style = /^(\/\/|#)/.test(word) ? "comment" : /^["'`]/.test(word) ? "string"
        : keywords.has(word) ? "keyword" : /^\d/.test(word) ? "number" : /^[A-Z]/.test(word) ? "type"
        : /^\s*\(/.test(line.slice(pos)) ? "call" : "";
      if (style) add(word, style); else parts.push(word);
    }
    return parts;
  });
}

function getContext(caseId: string, id: string) {
  const key = `${caseId}:${id}`;
  const cached = contexts.get(key);
  if (cached) return cached;
  const pending = fetch(`/api/cases/${encodeURIComponent(caseId)}/evidence/${encodeURIComponent(id)}`).then(async res => {
    if (!res.ok) throw new Error("전후 코드를 불러오지 못했습니다.");
    const context: Context = await res.json();
    return context;
  }).catch((err: unknown) => { contexts.delete(key); throw err; });
  contexts.set(key, pending);
  return pending;
}

export function CodeExhibit(props: ExhibitProps) {
  return <ExhibitView key={`${props.caseId}:${props.e.id}`} {...props}/>;
}
function ExhibitView({ e, caseId, allowExpand = true, compact = false }: ExhibitProps) {
  const [context, setContext] = useState<Context | null>(null);
  const [loading, setLoading] = useState(false), [copied, setCopied] = useState(false), [error, setError] = useState("");
  const lines = useMemo(() => context?.lines ?? e.excerpt.replace(/\r?\n$/, "").split(/\r?\n/), [context, e.excerpt]);
  const start = context?.startLine ?? e.line, end = context?.endLine ?? start + lines.length - 1;
  const ext = e.file.split(".").pop()?.toLowerCase() ?? "";
  const language = languages[ext] ?? context?.language ?? (ext || "text");
  const tokens = useMemo(() => tokenizeCode(lines, e.kind, /^(md|mdx|markdown)$/.test(ext)), [lines, e.kind, ext]);
  async function toggle() {
    setError(""); setCopied(false);
    if (context) { setContext(null); return; }
    if (!caseId) return;
    setLoading(true);
    try { setContext(await getContext(caseId, e.id)); }
    catch { setError("전후 코드를 불러오지 못했습니다. 다시 시도하세요."); }
    finally { setLoading(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(lines.join("\n")); setCopied(true); setError(""); }
    catch { setError("복사하지 못했습니다. 코드를 선택해 직접 복사하세요."); }
  }
  return <section className={`code-exhibit${compact ? " compact" : ""}`} aria-label={`${e.id} ${e.title}`}>
    <header className="exhibit-head"><div className="exhibit-meta"><b>{e.id}</b><span>{kindLabels[e.kind]}</span>{e.symbol && <code>{e.symbol}</code>}</div>
      <div className="exhibit-path"><code>{e.file}:{start}-{end}</code><span>{language}</span></div>
      <div className="exhibit-tools"><button type="button" onClick={copy}>{copied ? "복사됨 ✓" : "복사"}</button>
        {caseId && allowExpand && <button type="button" aria-expanded={!!context} disabled={loading} onClick={toggle}>{loading ? "불러오는 중…" : context ? "핵심 발췌만 보기" : "전후 코드 ±20줄 펼치기"}</button>}</div>
    </header>
    <div className="code-scroll" tabIndex={0} role="region" aria-label={`${e.file} 코드`}><pre><code>{tokens.map((parts, i) => {
      const n = start + i, marked = context?.expanded && n >= context.highlightStart && n <= context.highlightEnd;
      return <span key={n} className={`code-row${marked ? " target-line" : ""}`}><span className="line-no" aria-hidden="true">{n}</span><span>{parts}</span></span>;
    })}</code></pre></div>
    {context && !context.expanded && <p role="status">원본 문맥이 없어 보관된 발췌를 표시합니다.</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
