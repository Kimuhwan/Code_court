import { IntakeDesk } from "@/components/intake-desk";
import { caseStore } from "@/lib/storage/case-store";

export const dynamic = "force-dynamic";
export default function Reception() {
  return <IntakeDesk entries={caseStore.list()}/>;
}
