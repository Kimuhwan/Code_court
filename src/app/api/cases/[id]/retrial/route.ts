import { body, respond, text, type CaseContext } from "@/lib/api";
import { caseStore } from "@/lib/storage/case-store";

export const POST = (req: Request, ctx: CaseContext) => respond(async () => {
  const b = await body(req);
  return caseStore.retrial((await ctx.params).id, text(b.questionId), text(b.text));
});
