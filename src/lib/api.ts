import { CaseError } from "./case-error";
import { resolveIntensity, type Intake, type Intensity } from "@/types/case";

export type CaseContext = { params: Promise<{ id: string }> };
export async function respond(operation: () => unknown, status = 200) {
  try { const data = await operation(); return data instanceof Response ? data : Response.json(data, { status, headers: { "Cache-Control": "no-store" } }); }
  catch (e) {
    if (e instanceof CaseError) return Response.json({ error: e.message }, { status: e.status });
    console.error(e);
    return Response.json({ error: "로컬 기록을 처리하지 못했습니다." }, { status: 500 });
  }
}
export function checkOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && !["http", "https"].some(scheme => origin === `${scheme}://${req.headers.get("host")}`)) throw new CaseError("허용되지 않은 출처입니다.", 403);
}
export async function body(req: Request): Promise<Record<string, unknown>> {
  checkOrigin(req);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") throw new CaseError("JSON 요청이 필요합니다.", 415);
  const obj = await req.json().catch(() => null);
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new CaseError("잘못된 요청입니다.");
  if ("demoVariant" in obj) throw new CaseError("지원하지 않는 법정 종류입니다.");
  return obj;
}
export function text(value: unknown): string {
  if (typeof value !== "string") throw new CaseError("문자열 필드가 필요합니다.");
  return value.trim();
}

export function parseIntensity(value: unknown): Intensity | undefined {
  if (value === undefined || value === "gentle" || value === "standard" || value === "strict") return value;
  throw new CaseError("심문 난이도를 확인하세요.");
}
export function parseIntake(b: Record<string, unknown>): Intake {
  const projectPath = text(b.projectPath);
  const partScope = b.partScope === undefined ? undefined : text(b.partScope);
  const scopes = b.scopes ?? (typeof b.scope === "string" ? [b.scope === "all" ? "." : b.scope] : undefined);
  const githubRepo = b.githubRepo === undefined || b.githubRepo === "" ? undefined : text(b.githubRepo);
  if (!projectPath || !Array.isArray(scopes) || !scopes.length || !scopes.every(s => typeof s === "string" && s.trim()) ||
    (b.mode !== "mentor" && b.mode !== "interview") || typeof b.includeDiff !== "boolean") throw new CaseError("접수 항목을 확인하세요.");
  return { projectPath, spec: text(b.spec ?? ""), scopes: [...new Set<string>(scopes)], mode: b.mode, includeDiff: b.includeDiff,
    ...(partScope ? { partScope } : {}),
    intensity: resolveIntensity({ mode: b.mode, intensity: parseIntensity(b.intensity) }),
    ...(githubRepo ? { githubRepo } : {}) };
}
