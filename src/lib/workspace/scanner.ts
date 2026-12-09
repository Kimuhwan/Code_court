import { readFile, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { CaseError } from "../case-error";

const skip = new Set(".git node_modules .next dist build out venv .venv __pycache__ target bin obj .data .mixdog".split(" "));
const extensions = new Set("ts tsx mts cts js jsx mjs cjs py pyi java go rs c h cc hh cpp hpp cxx cs kt kts rb php swift sql md mdx json jsonc yaml yml toml xml html htm css scss sass less vue svelte dart scala sh bash ps1 lua r ex exs erl hrl fs fsx vb clj cljs groovy proto graphql tf txt ini".split(" "));
const filenames = new Set(["Dockerfile", "Makefile", "Gemfile", "Rakefile", "CMakeLists.txt"]);
type Rule = { base: string; pattern: string; anchored: boolean; directory: boolean; negate: boolean };

function fileReferencePattern(component: string) {
  const extension = [...extensions].join("|"), exactName = [...filenames].map(name => name.replaceAll(".", "\\.")).join("|");
  return String.raw`(?:[a-z]:)?[/\\]*(?:${component}+[/\\]+)*(?:${component}+\.(?:${extension})|${exactName})`;
}
const bareReference = fileReferencePattern(String.raw`[\p{L}\p{N}_$@.+-]`);
const quotedReference = fileReferencePattern(String.raw`[\p{L}\p{N}_$@. +()-]`);
const referencePattern = new RegExp(`(["'\`])(${quotedReference})\\1|(?<![\\p{L}\\p{N}_$./\\\\-])(${bareReference})(?![\\w$/\\\\-]|\\.[\\p{L}\\p{N}])`, "giu");

export function workspaceFileReferences(text: string) {
  return Array.from(text.matchAll(referencePattern), match => match[2] ?? match[3]);
}

async function ignoreRules(directory: string, base: string): Promise<Rule[]> {
  let contents: string;
  try { contents = await readFile(path.join(directory, ".gitignore"), "utf8"); }
  catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return []; throw e; }
  return contents.split(/\r?\n/).map(s => s.trimEnd()).filter(s => s && !s.startsWith("#")).map(s => {
    const negate = s.startsWith("!");
    const glob = negate ? s.slice(1) : s;
    const directory = glob.endsWith("/");
    const pattern = glob.replace(/\/$/, "");
    return { base, negate, directory, anchored: pattern.includes("/"), pattern: pattern.replace(/^\//, "") };
  });
}

type Counts = Map<string, number>;
const ranked = (counts: Counts) => [...counts].map(([extension, fileCount]) => ({ extension, fileCount }))
  .sort((a, b) => b.fileCount - a.fileCount || a.extension.localeCompare(b.extension));
function increment(counts: Counts, key: string) { counts.set(key, (counts.get(key) ?? 0) + 1); }

export function treeSummary(files: Iterable<string>) {
  let tree = "";
  for (const file of files) {
    if (tree.length + file.length + 1 > 8000) return tree + "…";
    tree += file + "\n";
  }
  return tree.trimEnd();
}

export async function scanWorkspace(input: string) {
  if (!input.trim() || /^(?:\\\\|\/\/)/.test(input)) throw new CaseError("로컬 프로젝트 폴더 경로를 입력하세요.");
  const projectPath = await realpath(input).catch(() => { throw new CaseError("프로젝트 경로를 찾을 수 없습니다."); });
  if (!(await stat(projectPath)).isDirectory()) throw new CaseError("프로젝트 경로가 폴더가 아닙니다.");
  const files = new Set<string>(), languages: Counts = new Map();
  const folders = new Map<string, { fileCount: number; counts: Counts }>();
  async function visit(base: string, inherited: Rule[]) {
    const dir = path.join(projectPath, base);
    const entries = await readdir(dir, { withFileTypes: true });
    const rules = entries.some(e => e.name === ".gitignore" && e.isFile())
      ? inherited.concat(await ignoreRules(dir, base)) : inherited;
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const name = entry.name, directory = entry.isDirectory();
      if (skip.has(name.toLowerCase()) || (!directory && !entry.isFile())) continue;
      const relative = base ? `${base}/${name}` : name;
      let ignored = false;
      for (const rule of rules) {
        if (rule.directory && !directory) continue;
        const candidate = rule.anchored ? relative.slice(rule.base ? rule.base.length + 1 : 0) : name;
        if (path.posix.matchesGlob(candidate, rule.pattern)) ignored = !rule.negate;
      }
      if (ignored) continue;
      if (directory) { await visit(relative, rules); continue; }
      const ext = path.extname(name).slice(1).toLowerCase();
      if (!extensions.has(ext) && !filenames.has(name)) continue;
      const key = ext ? `.${ext}` : name;
      files.add(relative);
      increment(languages, key);
      let prefix = "";
      for (const part of base.split("/").filter(Boolean).slice(0, 2)) {
        prefix = prefix ? `${prefix}/${part}` : part;
        const folder = folders.get(prefix) ?? { fileCount: 0, counts: new Map() };
        folder.fileCount++;
        increment(folder.counts, key);
        folders.set(prefix, folder);
      }
    }
  }
  try { await visit("", []); }
  catch { throw new CaseError("프로젝트 폴더를 읽을 수 없습니다. 접근 권한을 확인하세요."); }
  return { projectPath, files, totalFiles: files.size, languages: ranked(languages), tree: treeSummary(files),
    folders: [...folders].map(([path, f]) => ({ path, fileCount: f.fileCount, topExtensions: ranked(f.counts).slice(0, 5) })) };
}

export function selectedFiles(scan: Awaited<ReturnType<typeof scanWorkspace>>, scopes: string[]) {
  const valid = new Set([".", ...scan.folders.map(f => f.path)]);
  if (!scopes.length || scopes.some(s => !valid.has(s))) throw new CaseError("분석할 프로젝트 폴더를 다시 선택하세요.");
  const selected = new Set([...scan.files].filter(file => scopes.some(s => s === "." || file.startsWith(`${s}/`))));
  if (!selected.size) throw new CaseError("선택한 폴더에 분석할 소스 파일이 없습니다.");
  return selected;
}
