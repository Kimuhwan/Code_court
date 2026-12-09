import { notFound } from "next/navigation";
import { CaseError, caseStore } from "./storage/case-store";
import type { CaseContext } from "./api";

export async function loadCase(ctx: CaseContext) {
  const { id } = await ctx.params;
  try { return caseStore.get(id); }
  catch (e) { if (e instanceof CaseError && e.status === 404) notFound(); throw e; }
}
