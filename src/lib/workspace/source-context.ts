import { constants } from "node:fs";
import { open, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { CaseSession } from "@/types/case";
import { CaseError } from "../case-error";
import { demoSourceFiles } from "../seed";

const maxBytes = 1024 * 1024;
const forbidden = () => new CaseError("프로젝트 밖의 증거는 열 수 없습니다.", 403);
const languages: Record<string, string> = {
  ts: "typescript", tsx: "tsx", js: "javascript", jsx: "jsx", md: "markdown", py: "python", rs: "rust",
};

function inside(root: string, file: string) {
  const rel = path.relative(root, file);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

async function workspaceSource(project: string, file: string) {
  const parts = file.split(/[/\\]/).filter(p => p && p !== ".");
  if (!parts.length || parts.includes("..") || path.win32.isAbsolute(file) || file.includes(":")) throw forbidden();
  try {
    const root = await realpath(project);
    let target = root;
    for (const part of parts) {
      target = await realpath(path.join(target, part));
      if (!inside(root, target)) throw forbidden();
    }
    const handle = await open(target, constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const opened = await handle.stat({ bigint: true });
      const canonical = await realpath(target);
      if (!inside(root, canonical) || !opened.isFile()) throw forbidden();
      const current = await stat(canonical, { bigint: true });
      if (opened.dev !== current.dev || opened.ino !== current.ino) throw forbidden();
      if (opened.size > maxBytes) throw new CaseError("증거 파일이 1 MiB를 초과합니다.", 413);
      const buffer = Buffer.alloc(Number(opened.size));
      let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      return buffer.toString("utf8", 0, offset);
    } finally { await handle.close(); }
  } catch (error) {
    if (error instanceof Error && "code" in error && (error.code === "ENOENT" || error.code === "ENOTDIR")) return undefined;
    throw error;
  }
}

function sourceLines(text: string) {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

export async function loadEvidenceContext(session: CaseSession, evidenceId: string, radius = 20) {
  const e = session.file.evidence.find(item => item.id === evidenceId);
  if (!e) throw new CaseError("증거를 찾지 못했습니다.", 404);
  const excerpt = sourceLines(e.excerpt);
  const source = session.intake.projectPath ? await workspaceSource(session.intake.projectPath, e.file)
    : Object.hasOwn(demoSourceFiles, e.file) ? demoSourceFiles[e.file] : undefined;
  const full = source === undefined ? [] : sourceLines(source);
  const expanded = e.line <= full.length;
  const last = e.line + excerpt.length - 1;
  const totalLines = expanded ? full.length : last;
  const highlightEnd = Math.min(totalLines, last);
  const startLine = expanded ? Math.max(1, e.line - radius) : e.line;
  const endLine = expanded ? Math.min(totalLines, last + radius) : last;
  const ext = path.extname(e.file).slice(1).toLowerCase();
  return { evidenceId, file: e.file, title: e.title, symbol: e.symbol ?? "", kind: e.kind, language: languages[ext] ?? (ext || "text"),
    totalLines, startLine, endLine, highlightStart: e.line, highlightEnd, lines: expanded ? full.slice(startLine - 1, endLine) : excerpt, expanded };
}
