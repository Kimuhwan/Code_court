import { redirect } from "next/navigation";
import type { CaseContext } from "@/lib/api";
import { loadCase } from "@/lib/load-case";
import { answeredCount } from "@/lib/session";
import { Verdict } from "@/components/verdict";

export default async function VerdictPage(ctx: CaseContext) {
  const s = await loadCase(ctx);
  if (answeredCount(s) !== s.file.questions.length) redirect(`/case/${s.id}/court`);
  return <Verdict initial={s}/>;
}
