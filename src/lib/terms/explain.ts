// The explain stage: per clause group, one HIGH-effort deep-text pass writes
// VC-grade plain-English explanations grounded ONLY in the verified cells + the
// norms module (the model never invents a benchmark), then a LOW-effort
// generateObject structures the prose (dd/subagent.ts two-phase convention).
// A code-built fallback guarantees every clause always has an explanation.

import { generateObject } from "ai";
import { ddModel, generateDeepText, groqOptions, withGroqRetry } from "@/lib/ai/sdk";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";
import { clauseDef, NORMS_PROVENANCE, SEVERITY_LABELS } from "./norms";
import { ClauseExplanationsSchema } from "./schemas";
import type { ClauseGroup, ClauseRecord } from "./types";

const GROUP_LABELS: Record<ClauseGroup, string> = {
  economics: "Economics",
  control: "Control",
  other: "Other terms",
};

// Compact data block per clause: definition, the sheet's verified reading, the
// deterministic verdict, and the book's norm + counter, all clearly labeled.
function groupDigest(records: ClauseRecord[]): string {
  return records
    .map((r) => {
      const def = clauseDef(r.clauseKey);
      return [
        `### ${r.clauseKey} (${def.label})`,
        `definition: ${def.explainSeed}`,
        `market norm (${NORMS_PROVENANCE}): ${def.norm}`,
        r.normalized
          ? `this sheet (verified): ${JSON.stringify(r.normalized)}`
          : "this sheet: NOT ADDRESSED",
        r.cell.evidence ? `verbatim evidence: "${r.cell.evidence}"` : "verbatim evidence: none",
        `deterministic verdict: ${SEVERITY_LABELS[r.severity]}${r.walkAway ? ", consider walking" : ""}`,
        `negotiation doctrine for this clause: ${def.counterPlay}`,
      ].join("\n");
    })
    .join("\n\n");
}

export interface ClauseExplanation {
  clauseKey: string;
  explanation: string;
}

// Code-built fallback: definition + norm, always available, never model text.
function fallbackExplanation(r: ClauseRecord): string {
  const def = clauseDef(r.clauseKey);
  const reading = r.normalized
    ? `This sheet addresses it; see the verified value and evidence.`
    : `This sheet does not address it.`;
  return `${def.explainSeed} ${reading} Market norm (${NORMS_PROVENANCE}): ${def.norm}`;
}

export async function explainGroup(
  group: ClauseGroup,
  records: ClauseRecord[],
  dealLine: string,
): Promise<{ explanations: ClauseExplanation[]; tokens: number }> {
  const inGroup = records.filter((r) => r.group === group);
  if (inGroup.length === 0) return { explanations: [], tokens: 0 };

  const review = await generateDeepText({
    system: `You are a senior venture partner explaining a term sheet to a colleague who is sharp but not a lawyer. Plain English only: no legal jargon without an inline definition, no JSON, no code, no markdown tables. Ground every statement in the verified data provided; the deterministic verdicts are final and must not be contradicted or re-graded. Never invent a market norm: the only norms are the ones provided, attributed to ${NORMS_PROVENANCE}. Do not use em dashes.`,
    prompt: `DEAL\n${dealLine}\n\n${GROUP_LABELS[group].toUpperCase()} CLAUSES (verified data):\n\n${groupDigest(inGroup)}\n\nFor EACH clause above, write three short pieces in plain English:
1. plainEnglish: what this sheet actually says here (or that it says nothing), in one or two sentences a non-lawyer immediately understands.
2. whyItMatters: what this means for the people in this deal, concretely (who gains, who pays, when it bites).
3. negotiationNote: one actionable pointer, consistent with the provided doctrine line.
Keep each piece tight. Cover every clause, in the order given.`,
    maxOutputTokens: 16_000,
  });

  const fallback = inGroup.map((r) => ({
    clauseKey: r.clauseKey,
    explanation: fallbackExplanation(r),
  }));
  if (!review.text.trim()) return { explanations: fallback, tokens: review.tokens };

  try {
    const { object } = await withGroqRetry(() =>
      generateObject({
        model: ddModel,
        schema: ClauseExplanationsSchema,
        schemaName: "clause_explanations",
        prompt: `Convert this clause-by-clause review into the structured object, one entry per clause, preserving the wording. clauseKey must be the id in parentheses headers (e.g. "liquidation_preference_multiple").\n\nREVIEW:\n${review.text}`,
        maxOutputTokens: 8_000,
        maxRetries: 0, // withGroqRetry is the single retry layer (no SDK retry stacking)
        providerOptions: groqOptions("low", "hidden"),
      }),
    );
    const byKey = new Map(
      object.explanations.map((e) => [
        e.clauseKey,
        sanitizeModelText(
          cleanDashes(
            `${e.plainEnglish.trim()} ${e.whyItMatters.trim()} ${e.negotiationNote.trim()}`,
          ),
        ),
      ]),
    );
    return {
      explanations: inGroup.map((r) => ({
        clauseKey: r.clauseKey,
        explanation: byKey.get(r.clauseKey) || fallbackExplanation(r),
      })),
      tokens: review.tokens,
    };
  } catch (e) {
    console.error(`[terms] explain structuring failed for ${group}:`, e);
    return { explanations: fallback, tokens: review.tokens };
  }
}
