// Server-only generic Groq JSON caller. This is the robustness core shared by
// the thesis extractor and the inbound company-profile pipeline: strict
// json_schema (constrained decoding) with a json_object fallback, our own
// retry/backoff (the SDK's retries are disabled), and an empty-200 retry (Groq
// occasionally returns a 200 with an empty/degenerate body). It validates that
// the JSON parses and carries the expected keys; callers do domain validation on
// top ("validate, don't trust").

import Groq from "groq-sdk";

export const DEFAULT_MODEL = "openai/gpt-oss-120b";

let client: Groq | null = null;

function getClient(): Groq {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new Error("GROQ_API_KEY is not configured.");
  // maxRetries: 0 — we own retry/backoff so empty-response + schema-fallback
  // compose with transport retries instead of fighting them.
  if (!client) client = new Groq({ apiKey, timeout: 120_000, maxRetries: 0 });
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

function backoffMs(err: unknown, attempt: number): number {
  const headers = (err as { headers?: Record<string, string> } | undefined)?.headers;
  const retryAfter = headers?.["retry-after"];
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs > 0) return Math.min(secs * 1000, 20_000);
  }
  return Math.min(1000 * 2 ** attempt, 16_000);
}

// gpt-oss habitually emits U+2010 HYPHEN and U+2011 NON-BREAKING HYPHEN where an
// ASCII hyphen belongs ("open‑source", "pre‑seed", "5‑7%"). They render almost
// identically, so the defect is invisible in review but breaks substring search
// and copy-paste downstream. Both are pure lookalikes with no meaning an ASCII
// hyphen lacks, so fold them here, at the one boundary every structured
// extraction passes through. En/em dashes are left alone: those carry meaning.
export function normalizeLookalikeHyphens(s: string): string {
  return s.replace(/[‐‑]/g, "-");
}

// Groq sometimes returns a 200 with no usable content: empty/whitespace, "{}",
// a non-object, or an object missing every expected key. Treat all as transient.
export function isEmptyResponse(content: string, parsed: unknown, expectedKeys: string[]): boolean {
  if (!content || content.trim() === "") return true;
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return true;
  const keys = Object.keys(parsed as Record<string, unknown>);
  if (keys.length === 0) return true;
  if (expectedKeys.length === 0) return false;
  return !expectedKeys.some((k) => keys.includes(k));
}

export interface GroqJsonOptions {
  schemaName: string;
  schema: Record<string, unknown>;
  expectedKeys: string[];
  model?: string;
  temperature?: number;
  maxCompletionTokens?: number;
  reasoningEffort?: "low" | "medium" | "high";
  maxAttempts?: number;
}

// Run a strict-JSON Groq completion and return the parsed object (unknown — the
// caller validates the shape). Throws after exhausting retries.
export async function callGroqJson(
  messages: Groq.Chat.Completions.ChatCompletionMessageParam[],
  opts: GroqJsonOptions,
): Promise<unknown> {
  const groq = getClient();
  const maxAttempts = opts.maxAttempts ?? 5;
  let lastErr: unknown;
  let useObjectMode = false;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const completion = await groq.chat.completions.create({
        model: opts.model ?? DEFAULT_MODEL,
        messages,
        temperature: opts.temperature ?? 0.2,
        max_completion_tokens: opts.maxCompletionTokens ?? 4096,
        reasoning_effort: opts.reasoningEffort ?? "high",
        reasoning_format: "hidden",
        response_format: useObjectMode
          ? { type: "json_object" }
          : {
              type: "json_schema",
              json_schema: { name: opts.schemaName, strict: true, schema: opts.schema },
            },
      });

      const content = normalizeLookalikeHyphens(completion.choices?.[0]?.message?.content ?? "");
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(content);
      } catch {
        parsed = null;
      }

      if (isEmptyResponse(content, parsed, opts.expectedKeys)) {
        lastErr = new Error("Groq returned an empty response.");
        if (attempt < maxAttempts - 1) {
          await sleep(600 + attempt * 400);
          continue;
        }
        break;
      }
      return parsed;
    } catch (err) {
      lastErr = err;
      if (isSchemaError(err) && !useObjectMode) {
        useObjectMode = true;
        continue; // immediate retry in plain JSON mode
      }
      // A repeated schema/validate 400 (Groq occasionally emits a transient
      // json_validate_failed even in object mode) or a retryable transport
      // error: back off and retry until attempts are exhausted, rather than
      // throwing on the first blip and discarding an otherwise-good extraction.
      if (attempt < maxAttempts - 1 && (isRetryableStatus(err) || isSchemaError(err))) {
        await sleep(backoffMs(err, attempt));
        continue;
      }
      throw err;
    }
  }
  throw lastErr ?? new Error("Groq call failed.");
}

// Maps a Groq failure to a friendly, action-oriented message.
export function groqErrorMessage(err: unknown): string {
  if (statusOf(err) === 429) {
    return "The analyzer is busy right now. Give it a few seconds and try again.";
  }
  return "We couldn't analyze that automatically.";
}
