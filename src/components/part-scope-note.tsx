import type { Intake } from "@/types/case";

export function PartScopeNote({ partScope }: Pick<Intake, "partScope">) {
  if (!partScope?.trim()) return null;
  return <section className="intake-note">
    <h3 className="field-title">담당 파트 범위</h3>
    <pre className="wrap-anywhere">{partScope}</pre>
  </section>;
}
