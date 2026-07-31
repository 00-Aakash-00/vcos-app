import { callGroqJson, DEFAULT_MODEL } from "@/lib/ai/groq-json";
import { buildExtractionMessages, INBOUND_JSON_SCHEMA } from "./prompt";
import {
  type CompanyProfileCells,
  emptyProfile,
  PROFILE_FIELD_KEYS,
  type SourceBlock,
} from "./types";
import { verifyProfile } from "./verify";

export const EXTRACTION_MODEL = DEFAULT_MODEL;

// Keep the combined context comfortably inside gpt-oss-120b's window (64K),
// leaving room for reasoning + the JSON output. Truncate the longest
// blocks first so we never drop a whole short source (email) for one long one (deck).
const MAX_CONTEXT_CHARS = 140_000;
const EXTRACTION_ATTEMPTS: { reasoningEffort: "medium" | "low"; temperature: number }[] = [
  { reasoningEffort: "medium", temperature: 0.1 },
  { reasoningEffort: "low", temperature: 0.1 },
];

function capBlocks(blocks: SourceBlock[]): SourceBlock[] {
  let total = blocks.reduce((n, b) => n + b.text.length, 0);
  if (total <= MAX_CONTEXT_CHARS) return blocks;
  const ordered = [...blocks].sort((a, b) => b.text.length - a.text.length);
  for (const b of ordered) {
    if (total <= MAX_CONTEXT_CHARS) break;
    const over = total - MAX_CONTEXT_CHARS;
    const cut = Math.min(over, Math.max(0, b.text.length - 2000));
    if (cut > 0) {
      b.text = `${b.text.slice(0, b.text.length - cut)}\n[...truncated...]`;
      total -= cut;
    }
  }
  return blocks;
}

// Grounded extraction: strict-schema Groq call -> deterministic verifier.
// Generous token budget (quality over cost). Returns fully-grounded Cells. NEVER
// throws: a model/transport failure degrades to an empty profile (everything
// MISSING) so the pipeline produces a reviewable suggestion instead of dying
// (Karpathy: partial-failure tolerance; the human can fill the gaps).
export async function extractProfile(blocks: SourceBlock[]): Promise<CompanyProfileCells> {
  if (blocks.length === 0) return emptyProfile();
  const bounded = capBlocks(blocks.map((b) => ({ ...b })));
  let lastError: unknown;
  for (const attempt of EXTRACTION_ATTEMPTS) {
    try {
      const parsed = await callGroqJson(buildExtractionMessages(bounded), {
        schemaName: "company_profile",
        schema: INBOUND_JSON_SCHEMA as unknown as Record<string, unknown>,
        expectedKeys: PROFILE_FIELD_KEYS as string[],
        maxCompletionTokens: 24_000,
        temperature: attempt.temperature,
        reasoningEffort: attempt.reasoningEffort,
        maxAttempts: 6,
      });
      // Verify against the ORIGINAL (untruncated) blocks so a quote near a
      // truncation boundary still grounds.
      return verifyProfile(parsed, blocks);
    } catch (e) {
      lastError = e;
    }
  }

  console.error(
    "[extract] extraction failed, degrading to empty profile:",
    lastError instanceof Error ? lastError.message : lastError,
  );
  return emptyProfile();
}

// Merge two extraction rounds field by field. The later round saw strictly more
// sources, so it wins wherever it grounded a value — but it must never erase a
// field an earlier round already grounded.
//
// This replaces picking one whole result set by filled-field count. That
// comparison silently lost identity fields: enriching a Revolut pitch with web
// results produced a re-extract that dropped company_name, website, industry and
// elevator_pitch while gaining revenue, headcount, founded_year and location. The
// count went up, so the worse profile won, company_name fell back to the sender's
// domain, and the deal listed as "Outreach".
export function mergeProfiles(
  prev: CompanyProfileCells,
  next: CompanyProfileCells,
): CompanyProfileCells {
  const out = { ...prev };
  for (const k of PROFILE_FIELD_KEYS) {
    if ((next[k] as { status: string }).status !== "missing") {
      (out as Record<string, unknown>)[k] = next[k];
    }
  }
  return out;
}
