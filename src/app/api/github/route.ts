import { body, respond, text } from "@/lib/api";
import { CaseError } from "@/lib/case-error";
import { cancelGitHubLogin, checkGitHubAuth, fetchGitHubRepo, getGitHubLoginStatus, listGitHubRepos,
  resolveGitHubToken, startGitHubLogin, verifyGitHubToken } from "@/lib/workspace/github";

export const GET = (req: Request) => respond(async () => {
  const username = new URL(req.url).searchParams.get("username");
  if (username === null) return { ...await checkGitHubAuth(), login: getGitHubLoginStatus() };
  const [repos, auth] = await Promise.all([listGitHubRepos({ username }), checkGitHubAuth()]);
  return { repos, auth };
});

const optional = (value: unknown) => (value === undefined ? undefined : text(value) || undefined);

export const POST = (req: Request) => respond(async () => {
  const data = await body(req);
  if (data.action === "login") return startGitHubLogin();
  if (data.action === "cancel-login") return cancelGitHubLogin();
  if (data.action === "verify-token") return verifyGitHubToken(text(data.token));
  const token = await resolveGitHubToken({
    token: data.token === undefined ? undefined : text(data.token),
    cliUser: data.cliUser === undefined ? undefined : text(data.cliUser),
  });
  if (data.action === "list") return { repos: await listGitHubRepos({ username: optional(data.username), token }) };
  if (data.action !== undefined && data.action !== "fetch") throw new CaseError("지원하지 않는 GitHub 작업입니다.");
  return fetchGitHubRepo({ repoUrl: text(data.repoUrl), branch: optional(data.branch), token });
});
