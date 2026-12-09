import { body, respond, text, type CaseContext } from "@/lib/api";
import { caseStore } from "@/lib/storage/case-store";

export const POST = (req: Request, ctx: CaseContext) => respond(async () => {
  const b = await body(req);
  return caseStore.turn((await ctx.params).id, { questionId: text(b.questionId), text: text(b.text ?? ""), evidenceId: b.evidenceId === undefined ? undefined : text(b.evidenceId) });
});
