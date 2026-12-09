import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { CaseError } from "../case-error";

type Command = { executable: string; prefix: string[] };
function shim(directory: string): Command | undefined {
  const script = path.join(directory, "node_modules", "@openai", "codex", "bin", "codex.js");
  if (existsSync(script)) return { executable: process.execPath, prefix: [script] };
}
export function codexCommand(): Command {
  const bin = process.env.CODEX_BIN;
  if (bin && /\.m?js$/i.test(bin)) return { executable: process.execPath, prefix: [bin] };
  if (process.platform === "win32") {
    const dirs = (process.env.PATH ?? "").split(path.delimiter).map(dir => dir.replace(/^"|"$/g, "")).filter(Boolean);
    if (bin && /\.cmd$/i.test(bin)) {
      const cmd = path.basename(bin) === bin ? dirs.map(dir => path.join(dir, bin)).find(existsSync) : bin;
      if (cmd) {
        const command = shim(path.dirname(cmd));
        if (command) return command;
      }
      throw new CaseError("Codex 실행 파일을 찾을 수 없습니다. CODEX_BIN 설정을 확인하세요.", 503);
    }
    if (!bin) {
      for (const dir of dirs) {
        if (!existsSync(path.join(dir, "codex.cmd"))) continue;
        const command = shim(dir);
        if (command) return command;
      }
      return { executable: "codex.exe", prefix: [] };
    }
  }
  return { executable: bin || "codex", prefix: [] };
}

export async function codexVersion() {
  try {
    const { executable, prefix } = codexCommand();
    const { stdout } = await promisify(execFile)(executable, [...prefix, "--version"], { shell: false, windowsHide: true });
    return stdout.trim() || null;
  } catch { return null; }
}

export type CodexTransport = (call: {
  args: string[]; stdin: string; onLine: (line: string) => void; signal?: AbortSignal;
}) => Promise<void>;

export const runCodex: CodexTransport = async ({ args, stdin, onLine, signal }) => {
  const { executable, prefix } = codexCommand();
  const child = spawn(executable, [...prefix, ...args], { shell: false, windowsHide: true, signal, stdio: "pipe" });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  lines.on("line", onLine);
  child.stderr.resume();
  let failed = false;
  try {
    await new Promise<void>((resolve, reject) => {
      child.on("error", () => { failed = true; });
      child.stdin.on("error", () => { failed = true; });
      child.on("close", code => {
        if (signal?.aborted) reject(signal.reason);
        else if (failed || code !== 0) reject(new CaseError("Codex 실행에 실패했습니다. CLI 설치, 로그인 및 프로젝트 접근 권한을 확인하세요.", 502));
        else resolve();
      });
      child.stdin.end(stdin, "utf8");
    });
  } finally { lines.close(); }
};

export function progressFromLine(line: string) {
  let event;
  try { event = JSON.parse(line); } catch { return; }
  if (event?.type === "turn.started") return "검사가 사건 기록을 살펴보고 있습니다.";
  if (event?.type === "item.started" && event.item?.type === "command_execution") return "증거가 될 프로젝트 파일을 열람하고 있습니다.";
  if (event?.type === "item.completed" && event.item?.type === "command_execution") return "코드의 실행 흐름과 명세를 대조하고 있습니다.";
  if (event?.type === "item.completed" && event.item?.type === "agent_message") return "검사가 증거와 심문 기록을 정리하고 있습니다.";
}
