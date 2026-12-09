import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import type { CaseSession } from "@/types/case";
import { demoFile, demoIntake } from "../seed";
import { loadEvidenceContext } from "./source-context";

const demo: CaseSession = { id: "demo", createdAt: "", engine: "mock", trust: 60, turns: [], retrials: [], intake: demoIntake, file: demoFile };
async function directory(t: TestContext) {
  const root = await mkdtemp(path.join(os.tmpdir(), "court-context-"));
  t.after(() => rm(root, { recursive: true }));
  return root;
}
function session(projectPath: string, file: string): CaseSession {
  return { ...demo, intake: { ...demoIntake, projectPath }, file: { ...demoFile,
    evidence: [{ id: "code", kind: "code", file, title: "인증", symbol: "user", line: 3, excerpt: "셋\n넷" }] } };
}

test("workspace context returns numbered surrounding lines, and retains the saved excerpt if the file is missing", async t => {
  const dir = await directory(t);
  await writeFile(path.join(dir, "auth.ts"), "하나\r\n둘\r\n셋\r\n넷\r\n다섯\r\n여섯\r\n");
  const s = session(dir, "auth.ts");
  assert.deepEqual(await loadEvidenceContext(s, "code", 1), {
    evidenceId: "code", file: "auth.ts", kind: "code", title: "인증", symbol: "user", language: "typescript",
    totalLines: 6, startLine: 2, endLine: 5, highlightStart: 3, highlightEnd: 4, lines: ["둘", "셋", "넷", "다섯"], expanded: true,
  });
  const fallback = await loadEvidenceContext(session(dir, "missing.ts"), "code");
  assert.deepEqual([fallback.expanded, fallback.startLine, fallback.endLine, fallback.lines], [false, 3, 4, ["셋", "넷"]]);
});

test("demo exhibits expand to the original source with highlights exactly matching the saved excerpts", async () => {
  for (const e of demoFile.evidence) {
    const result = await loadEvidenceContext(demo, e.id);
    assert.ok(result.expanded);
    assert.ok(result.startLine < result.highlightStart);
    assert.equal(result.highlightStart, e.line);
    assert.equal(result.lines.slice(e.line - result.startLine, result.highlightEnd - result.startLine + 1).join("\n"), e.excerpt);
  }
  const checkout = await loadEvidenceContext(demo, "E02");
  assert.match(checkout.lines.join("\n"), /class CheckoutHandler/);
  assert.match(checkout.lines[checkout.highlightStart - checkout.startLine], /requireSession\(req\)/);
});

test("workspace context refuses path traversal and directory symlinks outside the workspace", async t => {
  const parent = await directory(t), root = path.join(parent, "shop"), outside = path.join(parent, "shop-copy");
  await mkdir(root); await mkdir(outside);
  await writeFile(path.join(outside, "test.ts"), "outside");
  await symlink(outside, path.join(root, "linked"), "junction");
  for (const file of ["../shop-copy/test.ts", path.join(outside, "test.ts"), "linked/test.ts", "linked/missing.ts"]) {
    await assert.rejects(loadEvidenceContext(session(root, file), "code"), { status: 403 });
  }
});

test("workspace source cap is one MiB in bytes", async t => {
  const root = await directory(t);
  await writeFile(path.join(root, "large.ts"), Buffer.alloc(1024 * 1024 + 1));
  await assert.rejects(loadEvidenceContext(session(root, "large.ts"), "code"), { status: 413 });
});
