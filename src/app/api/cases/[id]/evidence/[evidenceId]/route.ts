import { respond } from "@/lib/api";
import { caseStore } from "@/lib/storage/case-store";
import { loadEvidenceContext } from "@/lib/workspace/source-context";

export const GET = (_: Request, ctx: { params: Promise<{ id: string; evidenceId: string }> }) => respond(async () => {
  const { id, evidenceId } = await ctx.params;
  return loadEvidenceContext(caseStore.get(id), evidenceId);
});
