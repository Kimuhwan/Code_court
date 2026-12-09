import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { scanWorkspace, selectedFiles } from "./scanner";
import { extractGitDiff } from "./git-diff";

test("workspace scopes count only source files after inherited, local, and mandatory exclusions", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "court-workspace-"));
  t.after(() => rm(dir, { recursive: true }));
  for (const [file, content] of [
    [".gitignore", "generated/\n*.bak.ts\n!keep.bak.ts\n/docs/tmp/*.md"],
    ["src/.gitignore", "private-*.go"], ["src/api/main.py", ""], ["src/api/deep/query.sql", ""], ["src/keep.bak.ts", ""],
    ["docs/notes.md", ""], ["docs/tmp/ignore.md", ""], ["src/private-key.go", ""], ["src/foo.bak.ts", ""],
    ["target/result.rs", ""], ["src/generated/file.cs", ""], [".mixdog/file.yml", ""], ["src/icon.png", ""],
  ]) {
    const target = path.join(dir, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  const scan = await scanWorkspace(dir);
  assert.equal(scan.totalFiles, 4);
  assert.deepEqual(Object.fromEntries(scan.folders.map(f => [f.path, f.fileCount])), { docs: 1, src: 3, "src/api": 2 });
  assert.deepEqual(scan.languages.map(l => l.extension).sort(), [".md", ".py", ".sql", ".ts"]);
  assert.deepEqual([...selectedFiles(scan, ["src/api"])].sort(), ["src/api/deep/query.sql", "src/api/main.py"]);
  assert.throws(() => selectedFiles(scan, ["../"]), { status: 400 });
  await assert.rejects(scanWorkspace(path.join(dir, "missing")), { status: 400 });
  await assert.rejects(scanWorkspace(path.join(dir, ".gitignore")), { status: 400 });
});

test("a workspace outside Git has no change preview", async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "court-nonrepo-"));
  t.after(() => rm(dir, { recursive: true }));
  assert.equal(await extractGitDiff(dir), "");
});
