// Simulator contracts. All numbers flow clauses -> build.ts (code) -> Python
// (E2B) -> stored grid; the model never feeds arithmetic. The UI scrubs the
// precomputed grid client-side with zero latency.

// The four what-if toggles (bit order fixed; 16 combos precomputed):
//   bit 0: participating preferred ON (vs stripped to non-participating)
//   bit 1: full ratchet ON (vs broad-based weighted average) — only bites with bit 2
//   bit 2: a down round happens before exit
//   bit 3: option pool topped up inside the pre-money (founders absorb it)
export const TOGGLE_BITS = {
  participating: 1,
  fullRatchet: 2,
  downRound: 4,
  poolPreMoney: 8,
} as const;
export const COMBO_COUNT = 16;

export interface SimInput {
  /** New round size (USD). */
  roundUsd: number;
  /** Post-money valuation (USD). */
  postUsd: number;
  /** Liquidation preference multiple (e.g. 1). */
  prefMultiple: number;
  /** Participation cap multiple (of investment), null = uncapped when participating. */
  participationCapX: number | null;
  /** Whether THIS sheet is participating as written. */
  participatingAsWritten: boolean;
  /** Whether THIS sheet uses full ratchet as written. */
  fullRatchetAsWritten: boolean;
  /** Option pool as % of fully diluted post-close (0-60). */
  poolPct: number;
  /** Pool timing as written. */
  poolPreMoneyAsWritten: boolean;
  /** Exit values to evaluate (USD), ascending. */
  exits: number[];
  /** Down-round scenario assumptions (fixed, documented in the UI). */
  downRound: { raiseUsd: number; priceDropPct: number };
}

export interface ExitSlice {
  exitUsd: number;
  founders: number;
  employees: number;
  investor: number;
  newInvestor: number;
}

export interface ComboResult {
  /** Bitmask key (0-15). */
  combo: number;
  slices: ExitSlice[];
  /** Exit value above which the preference stops mattering (conversion point), null if never. */
  crossoverUsd: number | null;
  /** Ownership fractions at exit time under this combo (post any down round). */
  ownership: { founders: number; employees: number; investor: number; newInvestor: number };
}

export interface SimOutput {
  combos: ComboResult[];
  /** Echo of the validated inputs the grid was computed from. */
  inputs: SimInput;
}

export interface CascadeRound {
  label: string;
  preUsd: number;
  raiseUsd: number;
  founders: number;
  employees: number;
  investors: number;
}

export interface CascadeOutput {
  rounds: CascadeRound[];
}

/** Fields build.ts could not derive from the verified clauses; the UI prompts. */
export interface SimMissing {
  missing: ("roundUsd" | "postUsd")[];
}
