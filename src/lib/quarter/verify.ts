// The Quarter Close verifier — deterministic CODE between the extractor and
// the register (the terms/verify.ts port for LPA terms):
//  1. every "found"/"inferred" Cell's evidence must be a real verbatim
//     substring of the REDACTED document (whitespace-normalized; per-fragment
//     across ellipses) or the Cell is forced to MISSING — extraction runs on
//     redacted text, so a quote from an injected segment cannot ground, by
//     construction;
//  2. values are coerced into NormalizedTerms via lpa-norms (off-range
//     numbers and off-list enums die here, never in the math);
//  3. cross-field arithmetic: a step-down rate above the base rate, a
//     catch-up without a hurdle, or a recycling cap without permission are
//     flagged for review.

import { norm } from "@/lib/inbound/verify";
import { type NormalizedTerms, TERM_DEFS, type TermKey } from "./lpa-norms";

export interface TermCell {
  value: unknown;
  status: "found" | "missing" | "inferred";
  confidence: number;
  evidence: string | null;
  sourceRef: string | null;
}

export interface VerifiedTerm<K extends TermKey = TermKey> {
  cell: TermCell;
  normalized: NormalizedTerms[K] | null;
  needsReview: boolean;
}

const missingCell = (): TermCell => ({
  value: null,
  status: "missing",
  confidence: 0,
  evidence: null,
  sourceRef: null,
});

const missingTerm = (needsReview = false): VerifiedTerm => ({
  cell: missingCell(),
  normalized: null,
  needsReview,
});

// The injected redaction marker is exactly "[REDACTED]" (norm -> "[redacted]").
// Match the complete marker anywhere, plus a marker truncated at the end of a
// quote (the model stopped mid-marker). Deliberately NOT a bare "[redacted"
// substring: real legalese can carry annotations like "[redacted per side
// letter]" that legitimately ground, and those must not be rejected.
const REDACTION_MARKER_RE = /\[redacted\]|\[redacted\s*$/;

function grounded(evidence: string | null, doc: string): boolean {
  if (!evidence) return false;
  // Check the WHOLE quote BEFORE splitting so the marker can't hide across a
  // fragment boundary; a quote that touches the marker is an injected segment
  // trying to testify.
  if (REDACTION_MARKER_RE.test(norm(evidence))) return false;
  const fragments = evidence
    .split(/\.{3,}|…|\[\.\.\.\]/)
    .map((f) => norm(f))
    .filter((f) => f.length >= 4);
  if (fragments.length === 0) return false;
  if (fragments.some((f) => REDACTION_MARKER_RE.test(f))) return false;
  return fragments.every((f) => doc.includes(f));
}

interface RawCell {
  value: unknown;
  status: string;
  confidence: number;
  evidence: string | null;
  sourceRef: string | null;
}

function asRawCell(raw: unknown): RawCell {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    value: o.value ?? null,
    status: typeof o.status === "string" ? o.status : "missing",
    confidence: typeof o.confidence === "number" ? o.confidence : 0,
    evidence: typeof o.evidence === "string" ? o.evidence : null,
    sourceRef: typeof o.sourceRef === "string" ? o.sourceRef : null,
  };
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

function finalizeTerm<K extends TermKey>(
  key: K,
  raw: unknown,
  redactedDoc: string,
): VerifiedTerm<K> {
  const r = asRawCell(raw);
  const claimed = r.status === "found" || r.status === "inferred";
  if (!claimed || r.value === null) return missingTerm() as VerifiedTerm<K>;
  if (!grounded(r.evidence, redactedDoc)) return missingTerm() as VerifiedTerm<K>;
  const normalized = TERM_DEFS[key].normalize(r.value);
  if (normalized === null) {
    // Grounded quote, unusable value: missing + review, never garbage to math.
    return missingTerm(true) as VerifiedTerm<K>;
  }
  const status = r.status === "inferred" ? ("inferred" as const) : ("found" as const);
  return {
    cell: {
      value: r.value,
      status,
      confidence:
        status === "inferred"
          ? Math.min(0.6, clamp01(r.confidence || 0.5))
          : clamp01(r.confidence || 0.85),
      evidence: r.evidence,
      sourceRef: r.sourceRef,
    },
    normalized,
    needsReview: status === "inferred",
  };
}

/** Validate one raw extraction pass (one group's keys) against the redacted
 *  document. Keys absent from `raw` come back missing. */
export function verifyTermsPass(
  keys: TermKey[],
  raw: unknown,
  redactedMarkdown: string,
): Partial<Record<TermKey, VerifiedTerm>> {
  const doc = norm(redactedMarkdown);
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Partial<Record<TermKey, VerifiedTerm>> = {};
  for (const key of keys) {
    out[key] = finalizeTerm(key, o[key], doc);
  }
  return out;
}

/** Cross-field consistency over the MERGED terms (post-vote). Flags, never
 *  edits — each value is individually grounded. */
export function crossCheckTerms(terms: Partial<Record<TermKey, VerifiedTerm>>): void {
  const fee = terms.management_fee_rate?.normalized as
    | NormalizedTerms["management_fee_rate"]
    | null
    | undefined;
  const step = terms.management_fee_step_down?.normalized as
    | NormalizedTerms["management_fee_step_down"]
    | null
    | undefined;
  if (fee && step && terms.management_fee_step_down) {
    if (step.schedule.some((s) => s.pct > fee.pct)) {
      terms.management_fee_step_down.needsReview = true;
    }
  }
  const hurdle = terms.preferred_return_hurdle?.normalized;
  const catchUp = terms.gp_catch_up?.normalized as
    | NormalizedTerms["gp_catch_up"]
    | null
    | undefined;
  if (catchUp?.present && !hurdle && terms.gp_catch_up) {
    terms.gp_catch_up.needsReview = true; // a catch-up with nothing to catch up to
  }
  const recycling = terms.recycling?.normalized as NormalizedTerms["recycling"] | null | undefined;
  if (
    recycling &&
    !recycling.permitted &&
    recycling.capPctOfCommitments !== null &&
    terms.recycling
  ) {
    terms.recycling.needsReview = true;
  }
}
