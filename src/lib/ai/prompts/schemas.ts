type Schema = {
  type: "object" | "array" | "string" | "integer" | "boolean";
  properties?: Record<string, Schema>;
  additionalProperties?: false;
  required?: string[];
  items?: Schema;
  enum?: string[];
};
const str: Schema = { type: "string" };
const enumeration = (...values: string[]): Schema => ({ type: "string", enum: values });
const array = (items: Schema): Schema => ({ type: "array", items });
const object = (properties: Record<string, Schema>): Schema => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
const verdictFields = {
  ruling: enumeration("PASS", "PRESS", "OBJECTION"), prosecutorMood: enumeration("idle", "confident", "objection", "shocked"),
  defenseMood: enumeration("idle", "sweat", "assistant"), cutIn: enumeration("NONE", "OBJECTION", "HOLD_IT"),
  message: str, citedEvidenceId: str, assistantExplanation: str,
};
export const schemas = {
  prepare: object({
    title: str, summary: str,
    evidence: array(object({ id: str, kind: enumeration("spec", "code", "diff"), title: str, file: str, line: { type: "integer" }, excerpt: str, symbol: str })),
    questions: array(object({
      id: str, axis: enumeration("flow", "spec_alignment", "tradeoff", "edge_case"), interactionType: enumeration("chat", "present_evidence"),
      prompt: str, hint: str, evidenceId: str, focusLine: { type: "integer" }, explanation: str, concepts: array(array(str)),
      studyGuide: object({ whatItDoes: str, symbols: array(object({ name: str,
        kind: enumeration("class", "function", "method", "interface", "variable", "module", "file"), role: str })),
        whyDesigned: str, howToEvolve: str }),
    })),
  }),
  reviewScope: object({ findings: array(object({ questionId: str, evidenceId: str, relevant: { type: "boolean" },
    scopeQuote: str, evidenceQuote: str, reason: str })) }),
  evaluate: object({ ...verdictFields, followUpQuestion: str }),
  evaluateFinal: object(verdictFields),
  reconsider: object({ passed: { type: "boolean" }, feedback: str }),
};
export type Task = keyof typeof schemas;

export function conforms(schema: Schema, value: unknown): boolean {
  switch (schema.type) {
    case "object": return !!value && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).length === schema.required!.length && Object.entries(schema.properties!).every(([key, sub]) =>
        Object.hasOwn(value, key) && conforms(sub, (value as Record<string, unknown>)[key]));
    case "array": return Array.isArray(value) && value.every(item => conforms(schema.items!, item));
    case "integer": return Number.isSafeInteger(value);
    case "string": return typeof value === "string" && (!schema.enum || schema.enum.includes(value));
    case "boolean": return typeof value === "boolean";
  }
}
