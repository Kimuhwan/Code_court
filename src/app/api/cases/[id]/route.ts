import { checkOrigin, respond, type CaseContext } from "@/lib/api";
import { caseStore } from "@/lib/storage/case-store";

export const GET = (_: Request, ctx: CaseContext) => respond(async () => caseStore.get((await ctx.params).id));
export const DELETE = (req: Request, ctx: CaseContext) => respond(async () => {
  checkOrigin(req);
  caseStore.delete((await ctx.params).id);
  return new Response(null, { status: 204 });
});
