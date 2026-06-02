// Thesis extraction via Groq openai/gpt-oss-120b. The robust call machinery
// (strict json_schema + json_object fallback + retry/backoff + empty-200 retry)
// lives in the shared src/lib/ai/groq-json.ts so the inbound pipeline reuses the
// exact same recipe. This module is the thin thesis-specific layer: build the
// messages, call, then normalizeExtraction() — we validate, we don't trust. It
// never writes to the database.

import { callGroqJson, groqErrorMessage } from "@/lib/ai/groq-json";
import { buildExtractionMessages } from "./prompt";
import { emptyThesisFields, normalizeExtraction, THESIS_JSON_SCHEMA } from "./schema";
import type { ThesisExtraction } from "./types";

// Bound the input so a pasted essay can't blow past the free-tier token budget.
const MAX_INPUT_CHARS = 6000;

export async function extractThesis(rawText: string): Promise<ThesisExtraction> {
  const text = rawText.trim().slice(0, MAX_INPUT_CHARS);
  if (!text) return { fields: emptyThesisFields(), uncertainFields: [] };

  const parsed = await callGroqJson(buildExtractionMessages(text), {
    schemaName: "vc_thesis",
    schema: THESIS_JSON_SCHEMA as unknown as Record<string, unknown>,
    expectedKeys: Object.keys(emptyThesisFields()),
    maxCompletionTokens: 4096,
    temperature: 0.2,
    reasoningEffort: "high",
  });
  return normalizeExtraction(parsed);
}

// Friendly failure copy. The user can always fill the fields in manually, so
// failure is never a dead end.
export function extractionErrorMessage(err: unknown): string {
  return `${groqErrorMessage(err)} No problem, fill in whatever applies below.`;
}
