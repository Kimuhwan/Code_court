import { body, respond, text } from "@/lib/api";
import { codexVersion } from "@/lib/ai/codex-transport";
import { workspaceGit } from "@/lib/workspace/git-diff";
import { scanWorkspace } from "@/lib/workspace/scanner";

export const GET = () => respond(async () => {
  const version = await codexVersion();
  return { codexAvailable: version !== null, codexVersion: version };
});
export const POST = (req: Request) => respond(async () => {
  const scan = await scanWorkspace(text((await body(req)).projectPath));
  const { hasGit, diff } = await workspaceGit(scan.projectPath);
  return { projectPath: scan.projectPath, folders: scan.folders, totalFiles: scan.totalFiles, languages: scan.languages,
    tree: scan.tree, hasGit, diffPreviewBytes: Buffer.byteLength(diff) };
});
