import { redirect } from "next/navigation";
import type { CaseContext } from "@/lib/api";
import { loadCase } from "@/lib/load-case";
import { answeredCount } from "@/lib/session";
import { Courtroom } from "@/components/courtroom";

export default async function Court(ctx: CaseContext) {
  const s = await loadCase(ctx);
  if (answeredCount(s) === s.file.questions.length) redirect(`/case/${s.id}/verdict`);
  return <Courtroom initial={s}/>;
}
