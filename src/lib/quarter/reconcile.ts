// The reconciler: pure code, no model anywhere. Compares the computed per-LP
// capital accounts against the machine-read (and partner-checked) admin
// statement lines, names every difference as a typed discrepancy, and never
// adjusts anything. The administrator is the authority being checked AGAINST;
// Quarter Close never "corrects" the admin, and the admin never silently
// corrects the computation.

import type { FundMathLpResult } from "./types";

export const QC_RECON_VERSION = "qc-recon.2026-06";

/** $1 — administrator whole-dollar rounding stays inside tolerance. */
export const RECON_TOLERANCE_USD = 1.0;

export type DiscrepancyCode =
  | "ending_balance_mismatch"
  | "contributions_mismatch"
  | "distributions_mismatch"
  | "fee_mismatch"
  | "gain_loss_mismatch"
  | "unfunded_mismatch"
  | "lp_missing_from_statement"
  | "lp_unmatched_statement_line"
  | "statement_line_ungrounded"
  | "equalization_interest_not_modeled"
  | "fee_offset_not_modeled"
  | "marks_total_vs_nav";

export interface StatementLineForRecon {
  lpId: string | null;
  lpNameRaw: string | null;
  field:
    | "beginning_balance"
    | "contributions"
    | "distributions"
    | "management_fees"
    | "allocated_gain_loss"
    | "carry"
    | "ending_balance"
    | "unfunded_commitment"
    | "other";
  labelRaw: string | null;
  valueUsd: number;
  grounded: boolean;
  needsReview: boolean;
}

export interface ReconciliationFinding {
  code: DiscrepancyCode;
  lpId: string | null;
  computedUsd: number | null;
  statementUsd: number | null;
  deltaUsd: number | null;
  /** Inputs for the fixed-grammar trace sentence; plain words, no jargon. */
  detail: string;
}

const FIELD_TO_CODE: Partial<Record<StatementLineForRecon["field"], DiscrepancyCode>> = {
  contributions: "contributions_mismatch",
  distributions: "distributions_mismatch",
  management_fees: "fee_mismatch",
  allocated_gain_loss: "gain_loss_mismatch",
  ending_balance: "ending_balance_mismatch",
  unfunded_commitment: "unfunded_mismatch",
};

const r2 = (v: number) => Math.round(v * 100) / 100;

/** The computed value for one PRIMARY tie-out field. Carry, allocated gain
 *  (loss), and beginning balance are intentionally null: they are internal
 *  allocations or presentation residuals an administrator may show
 *  differently, and the ending-balance tie catches any error in them. */
function computedFor(lp: FundMathLpResult, field: StatementLineForRecon["field"]): number | null {
  switch (field) {
    case "contributions":
      return lp.contributions;
    case "distributions":
      return lp.distributions;
    case "management_fees":
      return lp.feesCum;
    case "ending_balance":
      return lp.ending;
    case "unfunded_commitment":
      return lp.unfundedCommitment;
    default:
      return null;
  }
}

export function reconcile(args: {
  perLp: FundMathLpResult[];
  lines: StatementLineForRecon[];
  toleranceUsd?: number;
}): ReconciliationFinding[] {
  const tol = args.toleranceUsd ?? RECON_TOLERANCE_USD;
  const findings: ReconciliationFinding[] = [];
  const byLp = new Map(args.perLp.map((l) => [l.lpId, l]));

  const seenLpIds = new Set<string>();
  for (const line of args.lines) {
    // Unmatched LP name: the partner re-attributes; nothing compares.
    if (line.lpId === null) {
      findings.push({
        code: "lp_unmatched_statement_line",
        lpId: null,
        computedUsd: null,
        statementUsd: r2(line.valueUsd),
        deltaUsd: null,
        detail: `The statement lists "${line.lpNameRaw ?? "an unnamed account"}", which is not on the roster.`,
      });
      continue;
    }
    seenLpIds.add(line.lpId);
    const lp = byLp.get(line.lpId);
    if (!lp) continue;

    // Lines the administrator carries that we deliberately do not model
    // (equalization interest, fee offsets). Named, never absorbed. Classified
    // BEFORE the grounding gate because these are grounded statement lines we
    // route by their label, not tie-out fields.
    if (line.field === "other") {
      const label = line.labelRaw ?? "a line item";
      const isEqualization = /equali[sz]/i.test(label);
      const isOffset = /offset/i.test(label);
      if (!isEqualization && !isOffset) continue; // an "other" line we simply do not surface
      findings.push({
        code: isEqualization ? "equalization_interest_not_modeled" : "fee_offset_not_modeled",
        lpId: line.lpId,
        computedUsd: null,
        statementUsd: r2(line.valueUsd),
        deltaUsd: null,
        detail: isEqualization
          ? `The statement carries "${label}" for ${lp.name}. Quarter Close does not model equalization interest; the administrator's figure stands and this line is recorded as is.`
          : `The statement carries "${label}" for ${lp.name}. Fee offsets are recorded in the register but not computed; review this line by hand.`,
      });
      continue;
    }

    // Only the PRIMARY tie-out fields are reconciled. Carry, allocated gain
    // (loss), and beginning balance are internal allocations / presentation
    // residuals the administrator may show differently; the ending-balance tie
    // is the integrity check that catches any error in them.
    const computed = computedFor(lp, line.field);
    if (computed === null) continue;

    // A genuine grounding failure (the value could not be pinned to a
    // statement line) is the only thing held out of the tie-out for the
    // partner to confirm. A grounded line is trusted: grounding + the digit
    // match in extraction is the verification boundary.
    if (!line.grounded) {
      findings.push({
        code: "statement_line_ungrounded",
        lpId: line.lpId,
        computedUsd: null,
        statementUsd: r2(line.valueUsd),
        deltaUsd: null,
        detail: `The ${line.labelRaw ?? line.field.replace(/_/g, " ")} line for ${lp.name} could not be pinned to the statement; confirm it before it joins the tie-out.`,
      });
      continue;
    }

    const delta = r2(line.valueUsd - computed);
    if (Math.abs(delta) <= tol) continue;
    const code = FIELD_TO_CODE[line.field] ?? "ending_balance_mismatch";
    findings.push({
      code,
      lpId: line.lpId,
      computedUsd: r2(computed),
      statementUsd: r2(line.valueUsd),
      deltaUsd: delta,
      detail: `${lp.name}: the administrator's statement shows ${fmtUsd(line.valueUsd)}; our roll-forward computes ${fmtUsd(computed)}. The difference is ${fmtUsd(Math.abs(delta))}.`,
    });
  }

  // LPs the statement never mentions at all.
  for (const lp of args.perLp) {
    if (!seenLpIds.has(lp.lpId)) {
      findings.push({
        code: "lp_missing_from_statement",
        lpId: lp.lpId,
        computedUsd: lp.ending,
        statementUsd: null,
        deltaUsd: null,
        detail: `${lp.name} does not appear on the administrator's statement.`,
      });
    }
  }

  return findings;
}

function fmtUsd(v: number): string {
  const sign = v < 0 ? "-" : "";
  return `${sign}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
