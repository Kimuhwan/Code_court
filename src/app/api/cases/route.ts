import { body, parseIntake, parseIntensity, respond } from "@/lib/api";
import { demoIntake } from "@/lib/seed";
import { caseStore } from "@/lib/storage/case-store";
import { intensities, resolveIntensity } from "@/types/case";

export const GET = () => respond(() => caseStore.list());
export const POST = (req: Request) => respond(async () => {
  const b = await body(req);
  if (b.demo === true) {
    const intensity = parseIntensity(b.intensity) ?? resolveIntensity(demoIntake);
    return caseStore.create({ ...demoIntake, intensity, mode: intensities[intensity].defaultMode });
  }
  return caseStore.create(parseIntake(b));
}, 201);
