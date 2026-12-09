import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import Briefing from "@/app/case/[id]/briefing/page";
import { demoFile, demoIntake } from "@/lib/seed";
import { caseStore } from "@/lib/storage/case-store";
import type { CaseSession } from "@/types/case";

test("the briefing shows the saved responsibility excerpt with its indentation", async t => {
  const intake = { ...demoIntake, partScope: "결제 승인\n  중복 요청 처리" };
  const session: CaseSession = { id: "scope-test", intake, file: demoFile, engine: "mock", createdAt: "", trust: 60, turns: [], retrials: [] };
  t.mock.method(caseStore, "get", () => session);
  const html = renderToStaticMarkup(await Briefing({ params: Promise.resolve({ id: session.id }) }));
  assert.ok(html.includes("결제 승인\n  중복 요청 처리"));
});
