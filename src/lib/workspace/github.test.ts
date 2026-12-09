import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { cancelGitHubLogin, extractSpecContext, fetchGitHubRepo, getGitHubLoginStatus, listGitHubRepos,
  parseGitHubRepo, resolveGitHubToken, startGitHubLogin, verifyGitHubToken } from "./github";
import { POST } from "@/app/api/github/route";

async function temp(t: TestContext) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "court-github-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("GitHub slugs and remote URLs identify the repo and optional full branch", () => {
  for (const address of ["court/repo", "court/repo.git", "https://github.com/court/repo",
    "github.com/court/repo", "git@github.com:court/repo.git"]) {
    assert.deepEqual(parseGitHubRepo(address), { owner: "court", repo: "repo", branch: undefined });
  }
  assert.deepEqual(parseGitHubRepo("https://github.com/code-court/.github/tree/feature/a-1"), {
    owner: "code-court", repo: ".github", branch: "feature/a-1",
  });
});

test("parsing rejects traversal, option-like names and non-GitHub URLs", () => {
  for (const input of ["../name", "-x/name", "a/-x", "a/.", "a/..", "a/r/tree/one/../two",
    "a/r/tree/.", "a/r/tree/--help", "a/r/tree/x/-flag", "a/r/tree/test\\bad",
    "a/r/tree/%2e%2e", "a/r/tree/", "a/r/tree/x//y", "https://example.org/a/r", "a/r/pulls"]) {
    assert.throws(() => parseGitHubRepo(input), { name: "Error", status: 400 }, input);
  }
});

test("spec uses top-level documents, bounds the excerpt and falls back to the manifest", async t => {
  const dir = await temp(t);
  await mkdir(path.join(dir, "docs"));
  await writeFile(path.join(dir, "docs", "README.md"), "nested");
  await writeFile(path.join(dir, "package.json"), '{"description":"manifest context"}');
  assert.deepEqual(await extractSpecContext(dir), { readmePath: "package.json", autoSpec: "manifest context" });
  await writeFile(path.join(dir, "PrD.txt"), "Product brief");
  assert.deepEqual(await extractSpecContext(dir), { readmePath: "PrD.txt", autoSpec: "Product brief" });
  await writeFile(path.join(dir, "SPEC.md"), "Requirements");
  assert.deepEqual(await extractSpecContext(dir), { readmePath: "SPEC.md", autoSpec: "Requirements" });
  await writeFile(path.join(dir, "README.md"), "문".repeat(3000));
  assert.deepEqual(await extractSpecContext(dir), { readmePath: "README.md", autoSpec: "문".repeat(2500) });
});

test("authenticated listing includes private repo metadata and follows pagination", async () => {
  const row = { full_name: "court/demo", name: "demo", owner: { login: "court" }, description: null,
    language: "Go", default_branch: "trunk", private: true, updated_at: "2025-01-01T10:00:00Z",
    html_url: "https://github.com/court/demo", stargazers_count: 3 };
  const repos = await listGitHubRepos({ token: "test-token" }, async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, "/user/repos");
    assert.equal(url.searchParams.get("visibility"), "all");
    assert.equal(url.searchParams.get("affiliation"), "owner,collaborator,organization_member");
    assert.equal(url.searchParams.get("per_page"), "100");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-token");
    if (url.searchParams.get("page") === "1")
      return Response.json([], { headers: { link: '<https://api.github.com/user/repos?page=2>; rel="next"' } });
    assert.equal(url.searchParams.get("page"), "2");
    return Response.json([row]);
  });
  assert.deepEqual(repos, [{ fullName: "court/demo", owner: "court", name: "demo", description: null, language: "Go",
    defaultBranch: "trunk", private: true, updatedAt: "2025-01-01T10:00:00Z", htmlUrl: "https://github.com/court/demo",
    stargazersCount: 3 }]);
});

test("entering one's own username includes private repos but excludes other owners", async () => {
  const repos = await listGitHubRepos({ username: "Court", token: "dummy" }, async (input, init) => {
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer dummy");
    const { pathname } = new URL(String(input));
    if (pathname === "/user") return Response.json({ login: "court" });
    if (pathname !== "/user/repos") return Response.json([]);
    return Response.json(["COURT", "org"].map(login => ({
      owner: { login }, full_name: `${login}/secret`, private: true,
    })));
  });
  assert.deepEqual(repos.map(r => [r.fullName, r.private]), [["COURT/secret", true]]);
});

test("public user listing falls back to organizations on not found and maps GitHub failures", async () => {
  const options = { username: "court", token: "dummy" };
  const paths: string[] = [];
  assert.deepEqual(await listGitHubRepos(options, async input => {
    const url = new URL(String(input));
    paths.push(url.pathname);
    if (url.pathname === "/user") return Response.json({ login: "another-user" });
    if (url.pathname.startsWith("/users/")) return new Response(null, { status: 404 });
    assert.equal(url.searchParams.get("type"), "all");
    return Response.json([]);
  }), []);
  assert.deepEqual(paths, ["/user", "/users/court/repos", "/orgs/court/repos"]);
  for (const status of [401, 403, 404]) {
    await assert.rejects(listGitHubRepos(options, async () => new Response(null, { status })), { status });
  }
  await assert.rejects(listGitHubRepos({ ...options, username: "../court" }, async () => assert.fail()), { status: 400 });
});

test("token verification returns the authenticated login and granted scopes", async () => {
  assert.deepEqual(await verifyGitHubToken("dummy", async (input, init) => {
    assert.equal(String(input), "https://api.github.com/user");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer dummy");
    return Response.json({ login: "court" }, { headers: { "x-oauth-scopes": "repo, read:org" } });
  }), { username: "court", scopes: ["repo", "read:org"] });
});

test("token verification rejects invalid credentials with 401", async () => {
  await assert.rejects(verifyGitHubToken("invalid", async () => new Response(null, { status: 401 })), { status: 401 });
});

test("an explicitly empty browser credential cannot list repos as the machine user", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json([]));
  const result = await POST(new Request("http://localhost/api/github", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "list", username: "court", token: " " }),
  }));
  assert.equal(result.status, 401);
});

test("the shown CLI user must own the exact credential used by the operation", async () => {
  const read = async () => "fixture";
  const who: typeof fetch = async (input, init) => {
    assert.equal(String(input), "https://api.github.com/user");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer fixture");
    return Response.json({ login: "Other" });
  };
  await assert.rejects(resolveGitHubToken({ cliUser: "shown" }, read, who), { status: 401 });
  await assert.rejects(resolveGitHubToken({ cliUser: "shown" }, async () => "", who), { status: 401 });
  assert.equal(await resolveGitHubToken({ cliUser: "other" }, read, who), "fixture");
  assert.equal(await resolveGitHubToken({ token: "browser" }, () => assert.fail(), () => assert.fail()), "browser");
  assert.equal(await resolveGitHubToken({}, () => assert.fail(), () => assert.fail()), null);
});

test("public owner lookup sends no credential when the client has no identified account", async t => {
  t.mock.method(globalThis, "fetch", async (input: URL | string, init: RequestInit) => {
    assert.equal(new URL(input).pathname, "/users/court/repos");
    assert.equal(new Headers(init.headers).has("authorization"), false);
    return Response.json([]);
  });
  const response = await POST(new Request("http://localhost/api/github", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "list", username: "court" }),
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { repos: [] });
});

test("canceling a pending login stops the CLI and clears the device code", async t => {
  const child = spawn(process.execPath, ["-e", "process.stderr.write('Code: ABCD-EF12\\n');process.stdin.resume()"],
    { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
  const closed = once(child, "close");
  t.after(async () => { child.kill(); await closed; });
  const pending = await startGitHubLogin(() => child);
  assert.equal(pending.userCode, "ABCD-EF12");
  assert.equal(pending.verificationUri, "https://github.com/login/device");
  assert.equal(pending.status, "pending");
  cancelGitHubLogin();
  assert.equal(child.killed, true);
  await closed;
  assert.deepEqual(getGitHubLoginStatus(), { status: "idle", userCode: null, verificationUri: null, error: null });
});

test("PAT clones ignore ambient rewrites and preserve each acquired branch for analysis", async t => {
  const dir = await temp(t);
  const rootDir = path.join(dir, "cache"), source = path.join(dir, "seed"), bare = path.join(dir, "bare.git");
  const config = path.join(dir, "gitconfig");
  const env = { GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1" };
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  }
  const run = promisify(execFile);
  const git = (...args: string[]) => run("git", args, { cwd: dir, windowsHide: true });
  const seed = (...args: string[]) => git("-C", source, ...args);
  await git("init", "--initial-branch=trunk", source);
  await seed("config", "user.name", "Tester");
  await seed("config", "user.email", "tester@example.invalid");
  await writeFile(path.join(source, "README.md"), "Project brief");
  await seed("add", "README.md");
  await seed("commit", "-m", "Initial brief");
  await writeFile(path.join(source, "main.ts"), "export const version = 1;");
  await seed("add", "main.ts");
  await seed("commit", "-m", "First implementation");
  await git("clone", "--bare", "--", source, bare);
  const repoUrl = "https://github.com/court/demo.git";
  const sshUrl = "ssh://127.0.0.1:1/machine";
  await git("config", "--file", config, `url.${sshUrl}.insteadOf`, repoUrl);
  assert.equal((await git("ls-remote", "--get-url", repoUrl)).stdout.trim(), sshUrl);
  await mkdir(rootDir);
  await symlink(source, path.join(rootDir, "court__demo"), "junction");
  const token = "sample-secret";
  const options = { repoUrl, token, rootDir };
  const fixtureGit: NonNullable<Parameters<typeof fetchGitHubRepo>[1]> = async (args, cwd, env) => {
    if (args.includes("clone")) {
      const real = (...args: string[]) => run("git", args, { cwd, env, windowsHide: true });
      assert.equal((await real("ls-remote", "--get-url", repoUrl)).stdout.trim(), repoUrl);
      await assert.rejects(real("ls-remote", sshUrl), { stderr: /transport 'ssh' not allowed/ });
      const header = await real("config", "--get-urlmatch", "http.extraheader", repoUrl);
      assert.ok(header.stdout.trim() === `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`);
      args = args.map(arg => arg === repoUrl ? pathToFileURL(bare).href : arg);
      env = { ...env, GIT_ALLOW_PROTOCOL: "file" };
    }
    return (await run("git", args, { cwd, env, windowsHide: true })).stdout.trim();
  };
  await assert.rejects(fetchGitHubRepo({ ...options, branch: "../escape" }, fixtureGit), { status: 400 });
  const clone = await fetchGitHubRepo(options, fixtureGit);
  const project = clone.workspace.projectPath;
  assert.equal(path.basename(project), "court__demo");
  assert.equal(clone.branch, "trunk");
  assert.equal(clone.commitMessage, "First implementation");
  assert.equal(clone.commitSha, (await seed("rev-parse", "--short", "HEAD")).stdout.trim());
  assert.equal(clone.workspace.hasGit, true);
  assert.ok(clone.workspace.diffPreviewBytes > 0);
  assert.equal(clone.workspace.totalFiles, 2);
  assert.equal(clone.autoSpec, "Project brief");
  const localConfig = await readFile(path.join(project, ".git", "config"), "utf8");
  assert.ok(!localConfig.includes(token) && !localConfig.includes(Buffer.from(`x-access-token:${token}`).toString("base64")));
  await seed("switch", "-c", "feature/update");
  await writeFile(path.join(source, "README.md"), "Updated brief");
  await seed("commit", "-am", "Update brief");
  await seed("push", bare, "feature/update");
  const refreshed = await fetchGitHubRepo({ ...options, branch: "feature/update" }, fixtureGit);
  assert.equal(refreshed.commitMessage, "Update brief");
  assert.equal(refreshed.autoSpec, "Updated brief");
  assert.equal(refreshed.workspace.totalFiles, 2);
  assert.notEqual(refreshed.workspace.projectPath, project);
  assert.equal(await readFile(path.join(project, "README.md"), "utf8"), "Project brief");
  assert.equal(await readFile(path.join(refreshed.workspace.projectPath, "README.md"), "utf8"), "Updated brief");
  assert.equal((await seed("branch", "--show-current")).stdout.trim(), "feature/update");
});
