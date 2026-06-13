// The register confirmation policy: a pure, versioned decision record in the
// pulse-policy shape, with ONE structural difference — autoEnter is pinned
// FALSE. LPA terms move real dollars every quarter; nothing enters the Fund
// Terms Register without a partner, no matter how clean the extraction. The
// policy's job is the review queue's ORDERING and REASONS, not auto-entry.

import { MATH_RELEVANT_KEYS, TERM_DEFS, type TermKey } from "./lpa-norms";

export const REGISTER_POLICY_VERSION = "qc-register-policy.2026-06";

export interface RegisterEntryFacts {
  termKey: TermKey;
  /** null = fund-level; an LP id = side-letter override scope. */
  lpId: string | null;
  /** Ensemble provenance from extraction. */
  voteCount: number;
  passCount: number;
  grounded: boolean;
  /** Deterministic severity from lpa-norms assess(). */
  severity: "ok" | "info" | "caution" | "red_flag";
}

export interface RegisterPolicyDecision {
  /** Pinned false — see module header. The check script asserts this. */
  autoEnter: false;
  reviewReason: string;
  /** Queue ordering: lower comes first. */
  priority: number;
}

export function applyRegisterPolicy(
  entry: RegisterEntryFacts,
  allEntries: RegisterEntryFacts[],
): RegisterPolicyDecision {
  const def = TERM_DEFS[entry.termKey];
  const reasons: string[] = [];
  let priority = 50;

  if (!entry.grounded) {
    reasons.push("the reading could not be pinned to the document text");
    priority = 0;
  }
  if (entry.passCount >= 2 && entry.voteCount < entry.passCount) {
    reasons.push("the readings disagreed");
    priority = Math.min(priority, 5);
  }
  if (entry.passCount >= 2 && entry.voteCount === 1) {
    reasons.push("only one reading found this term");
    priority = Math.min(priority, 10);
  }
  if (entry.severity === "red_flag") {
    reasons.push("the term sits far outside the book's norms");
    priority = Math.min(priority, 5);
  } else if (entry.severity === "caution") {
    reasons.push("the term sits outside the usual band");
    priority = Math.min(priority, 20);
  }
  if (entry.lpId !== null) {
    reasons.push("a side letter changes this for one LP");
    priority = Math.min(priority, 15);
  }
  if (def.mathRelevant) {
    priority = Math.min(priority, 25); // math gates assembly; surface early
  }

  // Deterministic MFN cross-check: any MFN holder + any fee break elsewhere
  // flags BOTH entries (pure set logic; elections stay a manual decision).
  const mfnHolders = allEntries.filter((e) => e.termKey === "mfn_clause" && e.lpId !== null);
  const feeBreaks = allEntries.filter(
    (e) => e.termKey === "side_letter_fee_break" && e.lpId !== null,
  );
  if (mfnHolders.length > 0 && feeBreaks.length > 0) {
    const isMfn = entry.termKey === "mfn_clause" && entry.lpId !== null;
    const isBreak = entry.termKey === "side_letter_fee_break" && entry.lpId !== null;
    const crossScope =
      (isMfn && feeBreaks.some((e) => e.lpId !== entry.lpId)) ||
      (isBreak && mfnHolders.some((e) => e.lpId !== entry.lpId));
    if (crossScope) {
      reasons.push("an MFN election may propagate this fee break");
      priority = Math.min(priority, 5);
    }
  }

  if (reasons.length === 0) {
    reasons.push("every register term waits for your confirmation");
  }

  return { autoEnter: false, reviewReason: reasons.join("; "), priority };
}

/** Assembly gate input: the set of confirmed term keys that must exist
 *  (fund-level) before the math may run. waterfall_type must additionally be
 *  european — recorded_not_modeled conventions disable assembly upstream. */
export function missingMathTerms(confirmedFundLevelKeys: TermKey[]): TermKey[] {
  // Terms that may legitimately be absent (confirmed-absent counts as
  // confirmed): step_down, hurdle, catch_up, recycling have honest defaults.
  const required: TermKey[] = ["management_fee_rate", "carried_interest_rate", "waterfall_type"];
  return required.filter((k) => !confirmedFundLevelKeys.includes(k));
}

export { MATH_RELEVANT_KEYS };
