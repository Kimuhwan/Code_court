import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const limit = 12 * 1024;
async function git(directory: string, args: string[]) {
  try {
    return (await run("git", ["-c", "core.fsmonitor=false", "--literal-pathspecs", ...args], {
      cwd: directory, shell: false, windowsHide: true, maxBuffer: limit, encoding: "buffer",
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    })).stdout.toString("utf8");
  } catch (e) {
    const error = e as NodeJS.ErrnoException & { stdout?: Buffer };
    if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return error.stdout?.subarray(0, limit).toString("utf8") ?? "";
    return "";
  }
}

export async function workspaceGit(directory: string, scopes = ["."]) {
  const hasGit = (await git(directory, ["rev-parse", "--is-inside-work-tree"])).trim() === "true";
  if (!hasGit) return { hasGit, diff: "" };
  const status = await git(directory, ["status", "--short", "--", ...scopes]);
  const diff = (rev: string) => git(directory, ["diff", "--no-ext-diff", "--no-textconv", "--ignore-submodules", "--relative", rev, "--", ...scopes]);
  const patch = await diff("HEAD") || await diff("HEAD~1..HEAD");
  const bytes = Buffer.from([status.trimEnd(), patch].filter(Boolean).join("\n"));
  return { hasGit, diff: new TextDecoder().decode(bytes.subarray(0, limit), { stream: true }) };
}

export async function extractGitDiff(directory: string, scopes?: string[]) {
  return (await workspaceGit(directory, scopes)).diff;
}
