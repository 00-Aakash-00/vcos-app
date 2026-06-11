// Terms Studio core types. Same Field Contract doctrine as the inbound pipeline
// (Karpathy: keep the model on a leash; verify, don't trust; mark missing, never
// guess): every clause read from a term sheet is a ClauseCell, never a bare value,
// and nothing is "found" without a verbatim evidence quote from the document.
// Severity is NEVER model output — it comes only from the deterministic assess()
// rubrics in norms.ts, keyed off code-normalized values.

// found = read verbatim from the document; inferred = reasoned (lower trust);
// missing = the sheet does not address it (a correct, expected answer);
// confirmed = a human reviewer set/edited it (fully trusted).
export type ClauseStatus = "found" | "missing" | "inferred" | "confirmed";

export interface ClauseCell {
  /** Raw extracted value (clause-specific shape); null whenever status === "missing". */
  value: unknown;
  status: ClauseStatus;
  /** 0-1; deterministically forced to 0 if the evidence substring check fails. */
  confidence: number;
  /** EXACT (whitespace-normalized) substring of the document; null when missing. */
  evidence: string | null;
  /** Optional locator within the document (section heading, page marker). */
  sourceRef?: string | null;
}

export const CLAUSE_GROUPS = ["economics", "control", "other"] as const;
export type ClauseGroup = (typeof CLAUSE_GROUPS)[number];

// The canonical 25-clause taxonomy (Venture Deals). These ids are the ONLY keys
// used in norms.ts, the DB CHECK constraint, fixtures, and the UI.
export const CLAUSE_KEYS = [
  "valuation_pre_money",
  "valuation_post_money",
  "liquidation_preference_multiple",
  "liquidation_preference_seniority",
  "participation",
  "participation_cap",
  "dividends",
  "anti_dilution_type",
  "anti_dilution_carveouts",
  "option_pool",
  "option_pool_timing",
  "vesting",
  "acceleration",
  "board_composition",
  "protective_provisions",
  "drag_along",
  "co_sale",
  "rofr_pro_rata",
  "registration_rights",
  "information_rights",
  "redemption_rights",
  "pay_to_play",
  "no_shop",
  "conditions_precedent",
  "legal_fees",
] as const;
export type ClauseKey = (typeof CLAUSE_KEYS)[number];

// Severity vocabulary (canonical; UI renders Standard / Worth knowing / Negotiate /
// Red flag, plus "Consider walking" when walkAway accompanies a red_flag).
export const SEVERITIES = ["ok", "info", "caution", "red_flag"] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Assessment {
  severity: Severity;
  walkAway: boolean;
  /** One-line deterministic note rendered with the benchmark ("88th percentile" style). */
  note: string;
}

// ---------------------------------------------------------------------------
// Normalized clause values: code-coerced, typed shapes the benchmark rubrics and
// the simulator consume. The extractor's raw values are coerced into these by
// coerce.ts / verify.ts — the model never feeds numbers to math directly.
// ---------------------------------------------------------------------------

export type ParticipationKind =
  | "non_participating"
  | "participating_capped"
  | "participating_uncapped";
export type AntiDilutionKind =
  | "weighted_average_broad"
  | "weighted_average_narrow"
  | "full_ratchet"
  | "none";
export type Seniority = "pari_passu" | "senior_stack" | "junior";
export type PoolTiming = "pre_money" | "post_money";
export type AccelerationKind = "none" | "single_trigger" | "double_trigger";
export type VotingStructure = "unified" | "per_series";

export interface NormalizedClauses {
  valuation_pre_money: { usd: number };
  valuation_post_money: { usd: number };
  liquidation_preference_multiple: { multiple: number };
  liquidation_preference_seniority: { kind: Seniority };
  participation: { kind: ParticipationKind };
  /** null cap = no cap stated (only meaningful when participation is capped). */
  participation_cap: { multiple: number | null };
  dividends: { pct: number | null; cumulative: boolean };
  anti_dilution_type: { kind: AntiDilutionKind };
  anti_dilution_carveouts: {
    employeePool: boolean;
    mna: boolean;
    equipment: boolean;
    other: string[];
  };
  option_pool: { pct: number };
  option_pool_timing: { timing: PoolTiming };
  vesting: { years: number; cliffMonths: number; founderCreditMonths: number };
  acceleration: { kind: AccelerationKind; extraMonths: number | null };
  board_composition: {
    founders: number;
    investors: number;
    independents: number;
    total: number;
  };
  protective_provisions: { items: string[]; voting: VotingStructure };
  drag_along: { present: boolean };
  co_sale: { present: boolean };
  rofr_pro_rata: { present: boolean; multipleOfProRata: number | null };
  registration_rights: { demand: boolean; piggyback: boolean; s3: boolean };
  information_rights: { present: boolean };
  redemption_rights: {
    present: boolean;
    startYear: number | null;
    adverseChangeTrigger: boolean;
  };
  pay_to_play: { present: boolean };
  no_shop: { days: number | null };
  conditions_precedent: { items: string[]; icApprovalAfterSignature: boolean };
  legal_fees: { capUsd: number | null };
}

export type NormalizedClause<K extends ClauseKey = ClauseKey> = NormalizedClauses[K];

// A clause as stored/rendered (term_sheet_clauses row shape, app side).
export interface ClauseRecord<K extends ClauseKey = ClauseKey> {
  clauseKey: K;
  group: ClauseGroup;
  cell: ClauseCell;
  normalized: NormalizedClauses[K] | null;
  severity: Severity;
  walkAway: boolean;
  explanation: string | null;
  rationale: string | null;
  needsReview: boolean;
}

// Sheet-level rollup persisted on term_sheets.summary (and rendered as the
// verdict frame). All plain data; the verdict line itself is composed in code.
export interface TermSheetSummary {
  verdict: "sign" | "negotiate" | "walk" | null;
  counts: { found: number; inferred: number; missing: number; confirmed: number };
  flags: { info: number; caution: number; red_flag: number };
  walkAway: boolean;
  /** Optional headline impact line computed by the simulator (never the LLM). */
  headline: string | null;
}
