import { Icon } from "./art";
import type { ReactNode } from "react";
export { CodeExhibit as Exhibit } from "./code-exhibit";

export function Heading({ step, en, title, note }: { step: number; en: string; title: string; note: ReactNode }) {
  return <div className="heading"><div className="kicker"><span className="rivet"/> {en} <i/> CODE COURT · LOCAL EDITION</div><h1>{title}<span className="title-dot">.</span></h1>
    <div className="heading-bottom"><p>{note}</p></div>
    <ol className="chapter-rail" aria-label="법정 진행 순서">{["접수", "브리핑", "심문", "판결"].map((chapter, i) => <li key={chapter} aria-current={i+1 === step ? "step" : undefined} className={i+1 < step ? "complete" : ""}><b>0{i+1}</b> {chapter}{i+1 < step && <span className="sr-only"> 완료</span>}</li>)}</ol></div>;
}
export function GithubBadge({ repo }: { repo: string }) {
  return <span className="github-badge"><Icon name="github" size={14}/> GitHub · {repo}</span>;
}
export async function post<T>(endpoint: string, data: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), signal });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error ?? "요청을 완료하지 못했습니다.");
  return result;
}
