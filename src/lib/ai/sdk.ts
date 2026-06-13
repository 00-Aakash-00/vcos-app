// Server-only Vercel AI SDK provider for Clarity's due-diligence engine. New DD code
// (generateText / generateObject / ToolLoopAgent tool-loops) goes through this; the
// existing inbound/thesis pipelines keep their own groq-sdk path in groq-json.ts.
//
// gpt-oss on Groq: one tool call per turn, 131K context, 65K max output, and strict
// json_schema is incompatible with tools in a single request — so the engine runs the
// tool loop in text mode, then a separate generateObject for the final structured output.

import { createGroq, type GroqLanguageModelOptions } from "@ai-sdk/groq";
import { generateText } from "ai";

export const DD_MODEL = "openai/gpt-oss-120b";

const groq = createGroq({ apiKey: process.env.GROQ_API_KEY });

// The diligence model, shared across subagents + synthesis.
export const ddModel = groq(DD_MODEL);

// gpt-oss reasoning controls (maps to reasoning_effort / reasoning_format). Default to
// high effort + hidden reasoning (matches groq-json.ts), so reasoning tokens don't bloat
// output. Pass to generate*/stream* as `providerOptions`.
export function groqOptions(
  effort: "low" | "medium" | "high" = "high",
  reasoningFormat: "parsed" | "raw" | "hidden" = "hidden",
): { groq: GroqLanguageModelOptions } {
  return { groq: { reasoningEffort: effort, reasoningFormat } };
}

// gpt-oss intermittently emits a spurious `commentary` function call (its harmony
// "commentary channel" leaking), which Groq rejects as a non-retryable 400
// (tool_use_failed) the AI SDK won't auto-retry. It also occasionally returns
// json_validate_failed. Both are transient model glitches — retry recovers them
// (this mirrors groq-json.ts's own retry/backoff). Genuine errors (bad input,
// auth) are not retried.
// gpt-oss tool-call/structured-output glitches Groq describes many ways; all are
// transient model-sampling errors that a fresh attempt usually clears.
const RETRYABLE =
  /tool_use_failed|commentary|tool call validation failed|failed to parse tool call|parse tool call arguments|tool choice is none|model called a tool|did not match schema|parsing failed|could not be parsed|failed to validate json|json_validate_failed|no object generated|rate.?limit|too many requests|\b(429|408|409|5\d\d)\b|timeout|fetch failed|terminated/i;

// Whether an error is a transient Groq/gpt-oss glitch a fresh attempt may clear.
// Exposed for callers that run their own retry loop with varied sampling params
// (replaying an identical low-temperature request often re-samples the same
// glitch, so diversity beats repetition for tool-loop failures).
export function isRetryableGroqError(e: unknown): boolean {
  const err = e as {
    message?: string;
    responseBody?: string;
    data?: { error?: { message?: string } };
  };
  const hay =
    [err.message, err.responseBody, err.data?.error?.message].filter(Boolean).join(" | ") ||
    String(e);
  return RETRYABLE.test(hay);
}

export async function withGroqRetry<T>(fn: () => Promise<T>, attempts = 8): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      // The actionable message is often nested in the provider error, not e.message.
      const err = e as {
        message?: string;
        responseBody?: string;
        data?: { error?: { message?: string } };
      };
      const hay =
        [err.message, err.responseBody, err.data?.error?.message].filter(Boolean).join(" | ") ||
        String(e);
      if (i < attempts - 1 && RETRYABLE.test(hay)) {
        await new Promise((r) => setTimeout(r, Math.min(700 * 2 ** i, 8_000)));
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

// Deep free-text generation at MAXIMUM reasoning effort (never reduced). Groq
// occasionally returns an empty body or a transient glitch for gpt-oss; both are
// retried with backoff (fresh sampling clears them). Returns empty text only after
// exhausting retries, so the caller can fall back to its raw evidence (never a hard
// fail). Free text only — no tools/schema to violate at high effort.
export async function generateDeepText(opts: {
  system?: string;
  prompt: string;
  maxOutputTokens?: number;
  attempts?: number;
  /** Reasoning effort. Defaults to "high" (unchanged for existing callers).
   *  Prose generation (writing a letter from given figures) is NOT a reasoning
   *  task: pass "low" so gpt-oss does not spend the whole token budget on
   *  hidden reasoning and return empty content. */
  reasoningEffort?: "low" | "medium" | "high";
}): Promise<{ text: string; tokens: number }> {
  const attempts = opts.attempts ?? 6;
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const r = await generateText({
        model: ddModel,
        system: opts.system,
        prompt: opts.prompt,
        maxOutputTokens: opts.maxOutputTokens ?? 32_000,
        maxRetries: 0, // generateDeepText's own loop is the single retry layer
        providerOptions: groqOptions(opts.reasoningEffort ?? "high", "hidden"),
      });
      if (r.text.trim()) return { text: r.text, tokens: r.usage?.totalTokens ?? 0 };
      lastErr = new Error("Groq returned an empty response."); // known transient issue -> retry
    } catch (e) {
      lastErr = e;
      const err = e as {
        message?: string;
        responseBody?: string;
        data?: { error?: { message?: string } };
      };
      const hay =
        [err.message, err.responseBody, err.data?.error?.message].filter(Boolean).join(" | ") ||
        String(e);
      if (!RETRYABLE.test(hay)) {
        console.error("[ai] deep generation non-retryable error:", err.message);
        break;
      }
    }
    await new Promise((r) => setTimeout(r, Math.min(700 * 2 ** Math.min(i, 4), 8_000)));
  }
  console.error(
    "[ai] deep generation exhausted retries:",
    lastErr instanceof Error ? lastErr.message : lastErr,
  );
  return { text: "", tokens: 0 };
}
