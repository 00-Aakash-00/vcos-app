// Quarter Close shared contracts. The fund-math input/output shapes are the
// binding interface between input assembly (confirmed register rows + roster
// + flows + marks), the E2B python job (py.ts), the reconciler, and the
// quarter-math-check gate — fixtures/quarter/MATH_CONVENTIONS.md governs the
// semantics; QC_MATH_VERSION stamps them.

export const QC_MATH_VERSION = "qc-math.2026-06";

export interface FeeWindow {
  /** First day the rate is in effect (ISO). Windows are contiguous. */
  start: string;
  /** Last day (ISO) or null = open through the period end. */
  end: string | null;
  annualPct: number;
  basis: "committed" | "invested" | "net_invested";
}

export interface FundMathFund {
  firstCloseDate: string;
  feeWindows: FeeWindow[];
  carry: {
    pct: number;
    hurdlePct: number | null;
    compounding: "annual" | "none";
    /** v1 computes european only; 'american' must never reach this input. */
    waterfall: "european";
    catchUpPct: number | null;
  };
  recyclingCapPct: number | null;
}

export interface FundMathLp {
  lpId: string;
  name: string;
  committedUsd: number;
  /** Confirmed side-letter override; replaces the rate in every window. */
  feePctOverride: number | null;
  /** kind = 'gp_commit' ⇒ both true. */
  feeExempt: boolean;
  carryExempt: boolean;
}

export interface FundMathFlow {
  lpId: string;
  kind: "call" | "distribution" | "recallable_distribution";
  amountUsd: number;
  date: string;
}

export interface FundMathPositionEvent {
  kind: "investment" | "follow_on" | "proceeds" | "write_off";
  amountUsd: number;
  costRelievedUsd: number | null;
  date: string;
}

export interface FundMathPosition {
  positionId: string;
  name: string;
  events: FundMathPositionEvent[];
  /** The partner's mark at the period end; null = unmarked (a failed check). */
  markUsd: number | null;
}

export interface FundMathInput {
  periodEnd: string; // always a calendar quarter end
  fund: FundMathFund;
  lps: FundMathLp[];
  flows: FundMathFlow[];
  positions: FundMathPosition[];
}

export interface FundMathCheck {
  key: string;
  pass: boolean;
  detail: string;
}

export interface FundMathLpResult {
  lpId: string;
  name: string;
  contributions: number;
  distributions: number;
  distributionsRecallable: number;
  feesCum: number;
  gainLossAllocated: number;
  carryAllocated: number;
  ending: number;
  unfundedCommitment: number;
}

export interface FundMathPositionResult {
  positionId: string;
  name: string;
  totalInvested: number;
  cost: number;
  realized: number;
  fmv: number;
  moic: number | null;
}

export interface FundMathOutput {
  fund: {
    paidIn: number;
    distributions: number;
    distributionsRecallable: number;
    feeCum: number;
    feeQuarter: number;
    carryAccrual: number;
    portfolioPnl: number;
    nav: number;
    cashBalance: number;
    dpi: number | null;
    tvpi: number | null;
    rvpi: number | null;
    netIrrPct: number | null;
  };
  perLp: FundMathLpResult[];
  perPosition: FundMathPositionResult[];
  checks: FundMathCheck[];
  recycling: { usedUsd: number; capUsd: number | null; warning: string | null };
  /** Display-rounded values keyed for the numeral audit (rounding lives
   *  beside the math so it can never drift). */
  audit: Record<string, string>;
  mathVersion: string;
}
