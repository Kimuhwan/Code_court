import { test } from "node:test";
import assert from "node:assert/strict";
import { body, parseIntake } from "./api";
import { CaseError } from "./case-error";
import { caseStore, CaseStore } from "./storage/case-store";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { POST as createCase } from "../app/api/cases/route";
import { GET as evidenceContext } from "../app/api/cases/[id]/evidence/[evidenceId]/route";
import "./workspace/workspace.test";
import { POST as analyze } from "../app/api/cases/analyze/route";
import { MockCourtAdapter } from "./ai/mock-adapter";

test("intake derives omitted intensity from mode, accepts overrides and rejects unknown levels", () => {
  const fields = { projectPath: ".", scopes: ["."], mode: "mentor", includeDiff: false };
  for (const githubRepo of [undefined, "shop/checkout"]) {
    const form = { ...fields, githubRepo, intensity: "strict" };
    const intake = parseIntake(form);
    assert.deepEqual([intake.intensity, intake.githubRepo], ["strict", githubRepo]);
  }
  assert.equal(parseIntake(fields).intensity, "standard");
  assert.equal(parseIntake({ ...fields, mode: "interview" }).intensity, "strict");
  for (const intensity of ["gentle", "standard", "strict"]) assert.equal(parseIntake({ ...fields, intensity }).intensity, intensity);
  for (const intensity of [null, "expert", 2, "constructor"]) assert.throws(() => parseIntake({ ...fields, intensity }), CaseError);
  assert.throws(() => parseIntake({ ...fields, mode: "gentle", intensity: "gentle" }), CaseError);
});

test("demo creation chooses the corresponding mode and serves the saved exhibit", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "court-api-"));
  t.after(() => rm(root, { recursive: true }));
  const store = new CaseStore(root);
  t.mock.method(caseStore, "create", store.create.bind(store));
  t.mock.method(caseStore, "get", store.get.bind(store));
  const create = (intensity?: unknown) => createCase(new Request("http://localhost/api/cases", { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ demo: true, intensity }) }));
  for (const [level, mode] of [[undefined, "mentor"], ["gentle", "mentor"], ["standard", "mentor"], ["strict", "interview"]]) {
    const response = await create(level);
    assert.equal(response.status, 201);
    const { id, intake } = await response.json();
    assert.deepEqual([intake.mode, intake.intensity], [mode, level ?? "standard"]);
    if (level === "gentle") {
      const get = (evidenceId: string) => evidenceContext(new Request("http://localhost"), { params: Promise.resolve({ id, evidenceId }) });
      const context = await get("E02");
      assert.equal(context.status, 200);
      assert.equal((await context.json()).symbol, "CheckoutHandler.handle");
      assert.equal((await get("unknown")).status, 404);
    }
  }
  assert.equal((await create("expert")).status, 400);
});

test("case creation and analysis reject a caller-selected court without saving a case", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "court-public-"));
  t.after(() => rm(root, { recursive: true }));
  const store = new CaseStore(root, undefined, () => new MockCourtAdapter());
  t.mock.method(caseStore, "create", store.create.bind(store));
  const form = { projectPath: root, scopes: ["."], mode: "mentor", includeDiff: false };
  for (const [handler, fields] of [[createCase, { demo: true }], [createCase, form], [analyze, form]] as const) {
    const req = new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...fields, demoVariant: "gyeongbaek" }) });
    assert.equal((await handler(req)).status, 400);
  }
  assert.deepEqual(store.list(), []);
});

test("part scope accepts document text separately from the spec and rejects non-text input", () => {
  const fields = { projectPath: ".", scopes: ["."], mode: "mentor", includeDiff: false, spec: "project-wide requirements" };
  const intake = parseIntake({ ...fields, partScope: "  my responsibility\nonly this flow  " });
  assert.equal(intake.partScope, "my responsibility\nonly this flow");
  assert.equal(intake.spec, fields.spec);
  assert.equal(parseIntake({ ...fields, partScope: " \n " }).partScope, undefined);
  for (const partScope of [null, 123, ["section"], { text: "section" }]) {
    assert.throws(() => parseIntake({ ...fields, partScope }), CaseError);
  }
});

test("the intake accepts its browser's origin despite an internal server URL, but rejects a foreign site", async () => {
  function intake(origin: string) {
    return new Request("http://localhost/api/cases", { method: "POST", headers: { "content-type": "application/json", host: "127.0.0.1:4300", origin }, body: '{"demo":true}' });
  }
  assert.deepEqual(await body(intake("http://127.0.0.1:4300")), { demo: true });
  await assert.rejects(body(intake("http://other.example")), { status: 403 });
});

test("analysis streams progress and a terminal courtroom error for an invalid workspace", async () => {
  const response = await analyze(new Request("http://localhost/api/cases/analyze", { method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ projectPath: "\u0000", scopes: ["."], mode: "mentor", includeDiff: false }) }));
  assert.match(response.headers.get("content-type")!, /text\/event-stream/);
  const frames = (await response.text()).trim().split("\n\n");
  assert.deepEqual(frames.map(f => f.split("\n")[0]), ["event: progress", "event: error"]);
  assert.match(JSON.parse(frames[1].split("\ndata: ")[1]).message, /경로/);
});

test("local and GitHub analyses keep the selected scope and difficulty", async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), "court-selection-"));
  t.after(() => rm(root, { recursive: true }));
  const store = new CaseStore(root, undefined, () => new MockCourtAdapter());
  t.mock.method(caseStore, "create", store.create.bind(store));
  for (const githubRepo of [undefined, "shop/checkout"]) {
    const intake = { projectPath: root, ...(githubRepo ? { githubRepo } : {}), spec: "checkout", partScope: "영수증 재사용", scopes: ["src"], includeDiff: true,
      mode: "interview", intensity: "strict" };
    const response = await analyze(new Request("http://localhost/api/cases/analyze", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify(intake) }));
    const complete = (await response.text()).split("\n\n").find(frame => frame.startsWith("event: complete\n"));
    assert.ok(complete);
    const saved = store.get(JSON.parse(complete.slice("event: complete\ndata: ".length)).id);
    assert.equal(saved.engine, "codex");
    assert.deepEqual(saved.intake, intake);
  }
});
