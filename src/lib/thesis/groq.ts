// Server-only Groq client for thesis extraction. Uses openai/gpt-oss-120b with
// strict structured outputs (constrained decoding) + max reasoning effort, so
// the model returns exactly our schema. The output is then run through
// normalizeExtraction() — we validate, we don't trust. This module never writes
// to the database; it only turns text into suggested fields for human review.
//
// Robustness: we own every retry path explicitly (the SDK's own retries are
// disabled). We retry on rate limits / 5xx with exponential backoff, fall back
// from strict json_schema to json_object if the schema is ever rejected, and
// — importantly — retry when Groq returns an empty string / empty object /
// no choices, which it occasionally does even on a 200.

import Groq from "groq-sdk";
import { buildExtractionMessages } from "./prompt";
import { emptyThesisFields, normalizeExtraction, THESIS_JSON_SCHEMA } from "./schema";
import type { ThesisExtraction } from "./types";

const MODEL = "openai/gpt-oss-120b";
// Bound the input so a pasted essay can't blow past the free-tier token budget.
const MAX_INPUT_CHARS = 6000;
const MAX_ATTEMPTS = 5;

// The keys a well-formed extraction must carry. Used to detect an "empty" 200.
const EXPECTED_KEYS = Object.keys(emptyThesisFields());

let client: Groq | null = null;

function getClient(): Groq {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("GROQ_API_KEY is not configured.");
  // maxRetries: 0 — we own all retry logic below so empty-response retries and
  // schema fallback compose with transport retries instead of fighting them.
  if (!client) client = new Groq({ apiKey, timeout: 60_000, maxRetries: 0 });
  return client;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function statusOf(err: unknown): number | undefined {
  return typeof err === "object" && err !== null ? (err as { status?: number }).status : undefined;
}

function isRetryableStatus(err: unknown): boolean {
  const s = statusOf(err);
  return s === 408 || s === 409 || s === 429 || (s !== undefined && s >= 500);
}

// 400/422 from strict mode => the schema was rejected; retry in plain JSON mode
// (the schema is also described in the system prompt, so this still works).
function isSchemaError(err: unknown): boolean {
  const s = statusOf(err);
  return s === 400 || s === 422;
}

// Honor a server-provided Retry-After, otherwise exponential backoff.
function backoffMs(err: unknown, attempt: number): number {
  const headers = (err as { headers?: Record<string, string> } | undefined)?.headers;
  const retryAfter = headers?.["retry-after"];
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs > 0) return Math.min(secs * 1000, 20_000);
  }
  return Math.min(1000 * 2 ** attempt, 16_000);
}

// Groq sometimes returns a 200 with no usable content: an empty/whitespace
// string, "{}", a non-object, or an object missing every expected key. Treat
// all of these as transient and retry. Exported for testing.
export function isEmptyResponse(content: string, parsed: unknown): boolean {
  if (!content || content.trim() === "") return true;
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return true;
  const keys = Object.keys(parsed as Record<string, unknown>);
  if (keys.length === 0) return true;
  return !EXPECTED_KEYS.some((k) => keys.includes(k));
}

export async function extractThesis(rawText: string): Promise<ThesisExtraction> {
  const text = rawText.trim().slice(0, MAX_INPUT_CHARS);
  if (!text) return { fields: emptyThesisFields(), uncertainFields: [] };

  const messages = buildExtractionMessages(text);
  const groq = getClient();
  let lastErr: unknown;
  let useObjectMode = false;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: messages as Groq.Chat.Completions.ChatCompletionMessageParam[],
        temperature: 0.2,
        max_completion_tokens: 4096,
        reasoning_effort: "high",
        reasoning_format: "hidden",
        response_format: useObjectMode
          ? { type: "json_object" }
          : {
              type: "json_schema",
              json_schema: { name: "vc_thesis", strict: true, schema: THESIS_JSON_SCHEMA },
            },
      });

      const content = completion.choices?.[0]?.message?.content ?? "";
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(content);
      } catch {
        parsed = null;
      }

      if (isEmptyResponse(content, parsed)) {
        // Empty/degenerate 200 — Groq does this occasionally. Retry quickly.
        lastErr = new Error("Groq returned an empty response.");
        if (attempt < MAX_ATTEMPTS - 1) {
          await sleep(600 + attempt * 400);
          continue;
        }
        break;
      }

      return normalizeExtraction(parsed);
    } catch (err) {
      lastErr = err;
      // Schema rejected by strict mode: drop to JSON mode and retry immediately.
      if (isSchemaError(err) && !useObjectMode) {
        useObjectMode = true;
        continue;
      }
      if (attempt < MAX_ATTEMPTS - 1 && isRetryableStatus(err)) {
        await sleep(backoffMs(err, attempt));
        continue;
      }
      throw err;
    }
  }

  throw lastErr ?? new Error("Groq extraction failed.");
}

// Maps an extraction failure to a friendly, action-oriented message. The user
// can always proceed by filling fields in manually, so failure is never a
// dead end.
export function extractionErrorMessage(err: unknown): string {
  if (statusOf(err) === 429) {
    return "The analyzer is busy right now. Give it a few seconds, or just fill in the fields below yourself.";
  }
  return "We couldn't analyze that automatically. No problem, fill in whatever applies below.";
}
