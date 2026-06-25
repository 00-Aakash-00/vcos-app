// Adversarial verification pass. An independent "skeptical IC member" reviews the
// analysts' findings for weak sourcing, contradictions across workstreams, and
// over-confidence (Karpathy: don't let the model grade itself; verify, cross-check).
// Runs at high reasoning effort as free text, then structures the result.

import { generateObject } from "ai";
import { ddModel, generateDeepText, groqOptions, withGroqRetry } from "@/lib/ai/sdk";
import { cleanDeep } from "@/lib/clarity/text";
import { type Verification, VerificationSchema } from "./schemas";
import type { WorkstreamResult } from "./synthesize";

// Keep the digest inside a safe prompt budget (mirrors the wiki cap in context.ts);
// an unbounded digest can blow the context window and silently void the review.
const MAX_DIGEST_CHARS = 80_000;

function claimsDigest(results: WorkstreamResult[]): string {
  return results
    .map((r) => {
      const claims =
        r.findings.claims
          .map(
            (c) =>
              `  - ${c.claim} [${c.confidence}] (source: ${c.source}; evidence: ${c.evidence})`,
          )
          .join("\n") || "  (none)";
      const flags = r.findings.redFlags.map((f) => `  - ${f}`).join("\n") || "  (none)";
      return `## ${r.label} (assessment: ${r.findings.assessment})\nClaims:\n${claims}\nRed flags:\n${flags}`;
    })
    .join("\n\n")
    .slice(0, MAX_DIGEST_CHARS);
}

export async function verifyFindings(opts: {
  companyContext: string;
  results: WorkstreamResult[];
}): Promise<Verification | null> {
  if (opts.results.length === 0) return null;
  const digest = claimsDigest(opts.results);

  const review = await generateDeepText({
    system:
      "You are a skeptical, independent Investment Committee member running an adversarial review of your analysts' due-diligence findings. You did NOT do the research. Your only job is to find weaknesses before the firm commits capital: claims not backed by a credible source, numbers that do not reconcile, claims that contradict each other across workstreams, and conclusions that are too optimistic for the evidence. Be tough, specific, and fair. Do not invent new facts; critique what is there. Do not use em dashes.",
    prompt: `INVESTMENT\n${opts.companyContext}\n\nANALYST FINDINGS:\n${digest}\n\nWrite a rigorous adversarial review: which claims are unsupported or only weakly sourced, where the workstreams contradict each other, where the analysis is over-confident relative to the evidence, and your overall confidence in the recommendation. Be specific and reference the claims.`,
    maxOutputTokens: 16_000,
  });
  if (!review.text.trim()) return null;

  try {
    const { object } = await withGroqRetry(() =>
      generateObject({
        model: ddModel,
        schema: VerificationSchema,
        schemaName: "verification",
        prompt: `Convert this adversarial review into the structured object. Preserve the reviewer's concerns (with severity), contradictions, unsupported claims, and overall confidence. Do not add new points.\n\nREVIEW:\n${review.text}`,
        maxOutputTokens: 8_000,
        maxRetries: 0, // withGroqRetry is the single retry layer (no SDK retry stacking)
        providerOptions: groqOptions("low", "hidden"),
      }),
    );
    return cleanDeep(object);
  } catch (e) {
    console.error("[dd] verification structuring failed:", e instanceof Error ? e.message : e);
    // The expensive adversarial prose already exists; don't discard it just because
    // structuring failed. Surface it as a single low-confidence concern instead.
    return cleanDeep({
      overallConfidence: "low",
      concerns: [{ issue: review.text.slice(0, 2000).trim(), severity: "medium" }],
      contradictions: [],
      unsupportedClaims: [],
    } satisfies Verification);
  }
}
