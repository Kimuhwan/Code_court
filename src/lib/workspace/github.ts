import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, open, readdir, readFile, realpath, rm } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { CaseError } from "../case-error";
import { workspaceGit } from "./git-diff";
import { scanWorkspace } from "./scanner";

const exec = promisify(execFile);
const processOptions = { shell: false, windowsHide: true } as const;

function validateOwner(owner: string) {
  if (owner.length > 39 || !/^[a-z\d]+(?:-[a-z\d]+)*$/i.test(owner))
    throw new CaseError("올바른 GitHub 사용자 또는 조직 이름을 입력하세요.");
  return owner;
}

function validateBranch(branch: string) {
  if (branch === "@" || branch.includes("..") || branch.endsWith(".") ||
      !branch.split("/").every(p => /^[\p{L}\p{N}_][\p{L}\p{N}._-]*$/u.test(p) && !p.endsWith(".lock")))
    throw new CaseError("올바른 Git 브랜치 이름을 입력하세요. 상대 경로나 옵션은 사용할 수 없습니다.");
  return branch;
}

export function parseGitHubRepo(input: string) {
  const [owner, rawRepo, ...tail] = input.trim()
    .replace(/^(?:(?:https:\/\/)?github\.com\/|git@github\.com:)/i, "").replace(/\/$/, "").split("/");
  validateOwner(owner);
  const repo = rawRepo?.replace(/\.git$/i, "");
  if (!repo || !/^[a-z\d._][a-z\d._-]{0,99}$/i.test(repo) || repo.includes("..") || repo.endsWith("."))
    throw new CaseError("GitHub 저장소 이름을 확인하세요. owner/repo 형식으로 입력하세요.");
  if (tail.length && tail[0] !== "tree") throw new CaseError("GitHub 저장소 또는 브랜치(/tree/브랜치) 주소를 입력하세요.");
  return { owner, repo, branch: tail.length ? validateBranch(tail.slice(1).join("/")) : undefined };
}

function gh(args: string[]) {
  return exec("gh", args, { ...processOptions, timeout: 4000, env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
}

export async function checkGitHubAuth() {
  try {
    await gh(["auth", "status", "--hostname", "github.com"]);
    const { stdout } = await gh(["api", "--hostname", "github.com", "user", "--jq", ".login"]);
    return { ghInstalled: true, ghAuthenticated: !!stdout.trim(), ghUser: stdout.trim() || null };
  } catch (e) {
    return { ghInstalled: (e as NodeJS.ErrnoException).code !== "ENOENT", ghAuthenticated: false, ghUser: null };
  }
}

async function readCliToken() {
  return (await gh(["auth", "token", "--hostname", "github.com"])).stdout.trim();
}

export async function resolveGitHubToken({ token, cliUser }: { token?: string; cliUser?: string }, readToken = readCliToken, request = fetch) {
  if (token !== undefined) {
    if (cliUser !== undefined) throw new CaseError("GitHub 인증 방식을 하나만 선택하세요.");
    if (!token.trim()) throw new CaseError("GitHub 토큰을 확인할 수 없습니다.", 401);
    return token.trim();
  }
  if (cliUser === undefined) return null;
  const cliToken = await readToken().catch(() => "");
  const identity = cliToken && await verifyGitHubToken(cliToken, request).catch(() => null);
  if (!identity || identity.username.toLowerCase() !== cliUser.toLowerCase())
    throw new CaseError("표시된 CLI 계정을 확인할 수 없습니다. 새로고침하거나 내 PAT로 연결하세요.", 401);
  return cliToken;
}

interface LoginState {
  status: "idle" | "pending" | "success" | "error";
  userCode: string | null;
  verificationUri: string | null;
  error: string | null;
}

const idle: LoginState = { status: "idle", userCode: null, verificationUri: null, error: null };
let login = { ...idle };
let cancelActiveLogin: (() => void) | undefined;

export function getGitHubLoginStatus() { return { ...login }; }

export function cancelGitHubLogin() {
  cancelActiveLogin?.();
  login = { ...idle };
  return getGitHubLoginStatus();
}

function spawnGitHubLogin() {
  return spawn("gh", ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--scopes", "repo", "--web"], {
    ...processOptions, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, GH_BROWSER: `${process.execPath} -e ""` },
  });
}

export async function startGitHubLogin(launch = spawnGitHubLogin) {
  cancelGitHubLogin();
  const failed = "GitHub CLI 로그인에 실패했습니다. 설치 및 연결 상태를 확인하세요.";
  let child: ReturnType<typeof spawnGitHubLogin>;
  try { child = launch(); } catch { throw new CaseError(failed, 502); }
  const session: LoginState = { ...idle, status: "pending", verificationUri: "https://github.com/login/device" };
  login = session;
  return new Promise<Omit<LoginState, "error">>((resolve, reject) => {
    function ready() {
      clearTimeout(codeWait);
      const { status, userCode, verificationUri } = session;
      resolve({ status, userCode, verificationUri });
    }
    function finish(error: string | null) {
      if (session.status !== "pending") return;
      clearTimeout(codeWait);
      clearTimeout(enterWait);
      clearTimeout(expiry);
      cancelActiveLogin = undefined;
      Object.assign(session, { status: error ? "error" : "success", error, userCode: null, verificationUri: null });
      if (error) reject(new CaseError(error, 502));
      else ready();
    }
    let entered = false;
    function enter() {
      if (!entered && session.status === "pending") {
        entered = true;
        child.stdin.write("\n");
      }
    }
    function stop(message: string) {
      finish(message);
      child.kill();
    }
    const codeWait = setTimeout(ready, 6000);
    const enterWait = setTimeout(enter, 700);
    const expiry = setTimeout(() => stop("GitHub 로그인 시간이 만료되었습니다. 다시 시도하세요."), 5 * 60_000);
    cancelActiveLogin = () => stop("GitHub 로그인이 취소되었습니다.");
    for (const stream of [child.stdout, child.stderr]) {
      let output = "";
      stream.setEncoding("utf8").on("data", (chunk: string) => {
        if (session.status !== "pending") return;
        output += chunk;
        const uri = output.match(/https:\/\/github\.com\/login\/device\b(?:[/?#][^\s\x1b<>"']*)?/i)?.[0];
        if (uri) session.verificationUri = uri;
        const code = !session.userCode && output.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/)?.[1];
        if (code) {
          session.userCode = code;
          enter();
          ready();
        }
      });
    }
    // gh may close stdin before the prompt acknowledgement; its exit reports the outcome.
    child.stdin.on("error", () => {});
    child.once("error", (error: NodeJS.ErrnoException) =>
      finish(error.code === "ENOENT" ? "GitHub CLI(gh)가 설치되어 있지 않습니다." : failed));
    child.once("close", code => finish(code === 0 ? null : failed));
  });
}

function githubRequest(endpoint: string, credential: string | null, request: typeof fetch) {
  return request(`https://api.github.com/${endpoint}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "code-court-local", ...(credential ? { Authorization: `Bearer ${credential}` } : {}) },
    cache: "no-store", redirect: "error",
  }).catch(() => { throw new CaseError("GitHub API에 연결할 수 없습니다.", 502); });
}

export async function verifyGitHubToken(token: string, request = fetch) {
  const invalid = new CaseError("GitHub 토큰을 확인할 수 없습니다.", 401);
  if (!token.trim()) throw invalid;
  const response = await githubRequest("user", token.trim(), request).catch(() => { throw invalid; });
  if (response.status !== 200) throw invalid;
  const username: unknown = (await response.json().catch(() => null))?.login;
  if (typeof username !== "string" || !username) throw invalid;
  const scopes = (response.headers.get("x-oauth-scopes") ?? "").split(",").map(scope => scope.trim()).filter(Boolean);
  return { username, scopes };
}

export interface GitHubRepoItem {
  fullName: string; owner: string; name: string; description: string | null; language: string | null;
  defaultBranch: string; private: boolean; updatedAt: string; htmlUrl: string; stargazersCount: number;
}
interface ApiRepo {
  full_name: string; owner: { login: string }; name: string; description: string | null; language: string | null;
  default_branch: string; private: boolean; updated_at: string; html_url: string; stargazers_count: number;
}

export async function listGitHubRepos({ username, token: credential = null }: { username?: string; token?: string | null }, request = fetch) {
  const user = username === undefined ? undefined : validateOwner(username.trim());
  if (!user && !credential) throw new CaseError("내 저장소를 보려면 GitHub CLI에 로그인하거나 토큰을 입력하세요.", 401);
  const identity = user && credential ? await verifyGitHubToken(credential, request).catch(() => null) : null;
  const self = !!user && identity?.username.toLowerCase() === user.toLowerCase();
  let endpoint = user && !self ? `users/${user}/repos` : "user/repos";
  const repos: GitHubRepoItem[] = [];
  for (let page = 1; page <= 3; page++) {
    const query = endpoint === "user/repos"
      ? "visibility=all&affiliation=owner,collaborator,organization_member&sort=updated&per_page=100"
      : `${endpoint.startsWith("orgs/") ? "type=all&" : ""}sort=updated&per_page=50`;
    const response = await githubRequest(`${endpoint}?${query}&page=${page}`, credential, request);
    if (response.status === 404 && user && page === 1 && endpoint.startsWith("users/")) {
      endpoint = `orgs/${user}/repos`;
      page = 0;
      continue;
    }
    if (response.status === 401) throw new CaseError("GitHub 인증에 실패했습니다. 토큰 또는 CLI 로그인을 확인하세요.", 401);
    if (response.status === 403) throw new CaseError("GitHub 접근 권한 또는 API 요청 한도를 확인하세요.", 403);
    if (response.status === 404) throw new CaseError("GitHub 사용자 또는 조직을 찾을 수 없습니다.", 404);
    if (!response.ok) throw new CaseError("GitHub 저장소 목록을 가져오지 못했습니다.", 502);
    for (const r of await response.json() as ApiRepo[]) {
      if (self && r.owner.login.toLowerCase() !== user.toLowerCase()) continue;
      repos.push({
        fullName: r.full_name, owner: r.owner.login, name: r.name, description: r.description, language: r.language,
        defaultBranch: r.default_branch, private: r.private, updatedAt: r.updated_at, htmlUrl: r.html_url,
        stargazersCount: r.stargazers_count,
      });
    }
    if (!/rel="next"/.test(response.headers.get("link") ?? "") || page === 3) return repos;
  }
  return repos;
}

export async function extractSpecContext(projectPath: string) {
  const files = (await readdir(projectPath, { withFileTypes: true })).filter(f => f.isFile()).map(f => f.name);
  const priorities = ["readme", "spec", "prd"];
  const rank = (file: string) => priorities.indexOf(path.parse(file).name.toLowerCase());
  for (const file of files.filter(f => /^(readme|spec|prd)(?:\.(md|markdown|txt))?$/i.test(f)).sort((a, b) => rank(a) - rank(b))) {
    const handle = await open(path.join(projectPath, file), "r");
    try {
      const buffer = Buffer.alloc(2500 * 4);
      const { bytesRead } = await handle.read(buffer);
      const autoSpec = buffer.toString("utf8", 0, bytesRead).trim().slice(0, 2500);
      if (autoSpec) return { readmePath: file, autoSpec };
    } finally { await handle.close(); }
  }
  if (files.includes("package.json")) {
    const contents = await readFile(path.join(projectPath, "package.json"), "utf8");
    try {
      const description = JSON.parse(contents)?.description;
      if (typeof description === "string" && description.trim())
        return { readmePath: "package.json", autoSpec: description.trim().slice(0, 2500) };
    } catch { /* A malformed manifest is not a specification. */ }
  }
  return { readmePath: null, autoSpec: "" };
}

function gitEnvironment(home: string): NodeJS.ProcessEnv {
  const { PATH, SystemRoot, TEMP, TMP, TMPDIR, NODE_ENV } = process.env;
  return { PATH, SystemRoot, TEMP, TMP, TMPDIR, NODE_ENV, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home,
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(home, ".gitconfig"), GIT_CEILING_DIRECTORIES: path.dirname(home),
    GIT_ALLOW_PROTOCOL: "https", GIT_TERMINAL_PROMPT: "0" };
}

async function runGit(args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  try {
    return (await exec("git", args, { ...processOptions, cwd, env, timeout: 60_000 })).stdout.trim();
  } catch { throw new CaseError("GitHub 저장소를 가져오지 못했습니다. 저장소, 브랜치와 접근 권한을 확인하세요.", 502); }
}

interface FetchOptions { repoUrl: string; branch?: string; token?: string | null; rootDir?: string }

export async function fetchGitHubRepo(options: FetchOptions, git = runGit) {
  const { owner, repo, branch: urlBranch } = parseGitHubRepo(options.repoUrl);
  let branch = options.branch === undefined ? urlBranch : validateBranch(options.branch);
  const base = path.resolve(options.rootDir ?? ".data/repos");
  await mkdir(base, { recursive: true });
  const root = await realpath(base);
  const snapshot = await mkdtemp(path.join(root, "intake-"));
  const projectPath = path.join(snapshot, `${owner}__${repo}`);
  try {
    const env = gitEnvironment(snapshot);
    const url = `https://github.com/${owner}/${repo}.git`;
    const token = options.token;
    await git(["-c", "credential.helper=", "-c", "http.followRedirects=false",
      "clone", "--template=", "--depth", "2", "--single-branch", "--no-recurse-submodules",
      ...(branch ? ["--branch", branch] : []), "--", url, projectPath], snapshot,
      token ? { ...env, GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
        GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}` } : env);
    const local = (args: string[]) => git(args, projectPath, env);
    branch ??= await local(["symbolic-ref", "--short", "HEAD"]);
    const commit = await local(["log", "-1", "--format=%h%x00%s", "HEAD", "--"]);
    const [commitSha, commitMessage] = commit.split("\0");
    const { folders, totalFiles, languages, tree } = await scanWorkspace(projectPath);
    const { hasGit, diff } = await workspaceGit(projectPath);
    return {
      owner, repo, fullName: `${owner}/${repo}`, branch, commitSha, commitMessage,
      ...await extractSpecContext(projectPath),
      workspace: { projectPath, folders, totalFiles, languages, tree, hasGit, diffPreviewBytes: Buffer.byteLength(diff) },
    };
  } catch (error) { await rm(snapshot, { recursive: true, force: true }); throw error; }
}

export type GitHubFetchResult = Awaited<ReturnType<typeof fetchGitHubRepo>>;
