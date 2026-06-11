// The Pulse rule engine: pure TS over the E2B-computed state (the rubric.ts
// shape — a versioned RULES const, code thresholds, code-built copy). Flags
// are OBSERVATIONS, never advice: "Implied runway is 5 months" states a fact;
// what to do about it is the partner's call. The engine returns the DESIRED
// open-flag set; the reconciler in compute.ts opens/resolves against it, and
// the unique (company, fingerprint where open) index makes re-fires no-ops.

import type { LedgerMathOutput } from "./ledger-math";

export const PULSE_RULES_VERSION = "pulse-rules.2026-06";

export type FlagSeverity = "watch" | "warn" | "critical";
export type RuleKey =
  | "runway_low"
  | "burn_spike"
  | "headcount_drop"
  | "revenue_drop"
  | "missed_cycles"
  | "contradiction"
  | "review_backlog";

// Thresholds (code constants in v1; a fund-configurable surface can come later).
export const RUNWAY_WARN_MONTHS = 9;
export const RUNWAY_CRITICAL_MONTHS = 6;
export const BURN_SPIKE_RATIO = 1.5; // latest > 1.5x prior
export const HEADCOUNT_DROP_PCT = 15;
export const REVENUE_DROP_PCT = 20;
export const MISSED_CYCLES = 2; // cycles of silence before the flag
export const CONTRADICTION_PCT = 5; // restated value differing by more than this
export const REVIEW_BACKLOG_DAYS = 7;

export interface DesiredFlag {
  ruleKey: RuleKey;
  severity: FlagSeverity;
  fingerprint: string;
  copy: string; // observation-phrased, code-built
  details: Record<string, unknown>;
}

export interface RestatementInput {
  metricKey: string;
  asOf: string;
  oldValue: number;
  newValue: number;
  restatedAt: string;
}

export interface RuleEngineInput {
  computed: LedgerMathOutput | null;
  company: {
    status: "active" | "paused" | "exited";
    cadence: "monthly" | "quarterly";
    cadenceDueDays: number;
    lastUpdateAt: string | null; // ISO timestamp
  };
  review: { pending: number; oldestPendingAt: string | null };
  restatements: RestatementInput[]; // recent superseding entries
  now: string; // ISO timestamp
}

const DAY_MS = 86_400_000;
const daysBetween = (a: string, b: string) =>
  Math.floor((new Date(b).getTime() - new Date(a).getTime()) / DAY_MS);

const fmtMonths = (m: number) => `${Math.round(m)} month${Math.round(m) === 1 ? "" : "s"}`;

// Revenue-family drop detection applies to each series independently.
const REVENUE_FAMILY = ["arr", "mrr", "revenue"] as const;

export function evaluateRules(input: RuleEngineInput): DesiredFlag[] {
  // Paused/exited companies carry no live flags.
  if (input.company.status !== "active") return [];
  const flags: DesiredFlag[] = [];
  const c = input.computed;

  // runway_low — implied runway (cash / net burn), the fund's own arithmetic.
  if (c?.runway_months != null) {
    const r = c.runway_months;
    if (r < RUNWAY_CRITICAL_MONTHS) {
      flags.push({
        ruleKey: "runway_low",
        severity: "critical",
        fingerprint: "runway_low:critical",
        copy: `Implied runway is ${fmtMonths(r)} at the current net burn.`,
        details: { runwayMonths: r, threshold: RUNWAY_CRITICAL_MONTHS, basis: "cash / net burn" },
      });
    } else if (r < RUNWAY_WARN_MONTHS) {
      flags.push({
        ruleKey: "runway_low",
        severity: "warn",
        fingerprint: "runway_low:warn",
        copy: `Implied runway is ${fmtMonths(r)} at the current net burn.`,
        details: { runwayMonths: r, threshold: RUNWAY_WARN_MONTHS, basis: "cash / net burn" },
      });
    }
  }

  // burn_spike — latest reported burn vs the prior point.
  const burn = c?.metrics.burn;
  if (burn?.latest && burn.prior && burn.prior.value > 0) {
    const ratio = burn.latest.value / burn.prior.value;
    if (ratio > BURN_SPIKE_RATIO) {
      flags.push({
        ruleKey: "burn_spike",
        severity: "warn",
        fingerprint: `burn_spike:${burn.latest.as_of}`,
        copy: `Net burn rose ${Math.round((ratio - 1) * 100)}% between ${burn.prior.as_of} and ${burn.latest.as_of}.`,
        details: {
          prior: burn.prior,
          latest: burn.latest,
          ratio: Math.round(ratio * 100) / 100,
          threshold: BURN_SPIKE_RATIO,
        },
      });
    }
  }

  // headcount_drop
  const hc = c?.metrics.headcount;
  if (hc?.latest && hc.prior && hc.prior.value > 0) {
    const dropPct = (100 * (hc.prior.value - hc.latest.value)) / hc.prior.value;
    if (dropPct > HEADCOUNT_DROP_PCT) {
      flags.push({
        ruleKey: "headcount_drop",
        severity: "warn",
        fingerprint: `headcount_drop:${hc.latest.as_of}`,
        copy: `Headcount fell from ${hc.prior.value} to ${hc.latest.value} (${Math.round(dropPct)}%).`,
        details: { prior: hc.prior, latest: hc.latest, dropPct: Math.round(dropPct) },
      });
    }
  }

  // revenue_drop — any revenue-family series falling beyond the threshold.
  for (const key of REVENUE_FAMILY) {
    const s = c?.metrics[key];
    if (!s?.latest || !s.prior || s.prior.value <= 0) continue;
    const dropPct = (100 * (s.prior.value - s.latest.value)) / s.prior.value;
    if (dropPct > REVENUE_DROP_PCT) {
      flags.push({
        ruleKey: "revenue_drop",
        severity: "warn",
        fingerprint: `revenue_drop:${key}:${s.latest.as_of}`,
        copy: `${s.label} fell ${Math.round(dropPct)}% between ${s.prior.as_of} and ${s.latest.as_of}.`,
        details: { metric: key, prior: s.prior, latest: s.latest, dropPct: Math.round(dropPct) },
      });
    }
  }

  // missed_cycles — pure date math on the negotiated cadence + delivery window.
  if (input.company.lastUpdateAt) {
    const cycleDays =
      (input.company.cadence === "monthly" ? 30 : 91) + input.company.cadenceDueDays;
    const silentDays = daysBetween(input.company.lastUpdateAt, input.now);
    if (silentDays > MISSED_CYCLES * cycleDays) {
      flags.push({
        ruleKey: "missed_cycles",
        severity: "warn",
        fingerprint: "missed_cycles",
        copy: `No update received in ${silentDays} days; the agreed cadence is ${input.company.cadence} with ${input.company.cadenceDueDays} days to deliver.`,
        details: { silentDays, cycleDays, missed: MISSED_CYCLES },
      });
    }
  }

  // contradiction — a confirmed restatement that moved a figure materially.
  for (const r of input.restatements) {
    if (r.oldValue === 0) continue;
    const movePct = Math.abs((100 * (r.newValue - r.oldValue)) / r.oldValue);
    if (movePct > CONTRADICTION_PCT) {
      flags.push({
        ruleKey: "contradiction",
        severity: "watch",
        fingerprint: `contradiction:${r.metricKey}:${r.asOf}`,
        copy: `The ${r.metricKey} figure for ${r.asOf} was restated by ${Math.round(movePct)}%.`,
        details: { ...r, movePct: Math.round(movePct) },
      });
    }
  }

  // review_backlog — figures waiting on the partner.
  if (
    input.review.pending > 0 &&
    input.review.oldestPendingAt &&
    daysBetween(input.review.oldestPendingAt, input.now) > REVIEW_BACKLOG_DAYS
  ) {
    flags.push({
      ruleKey: "review_backlog",
      severity: "watch",
      fingerprint: "review_backlog",
      copy: `${input.review.pending} figure${input.review.pending === 1 ? "" : "s"} have waited in review for over a week.`,
      details: {
        pending: input.review.pending,
        oldestPendingAt: input.review.oldestPendingAt,
        thresholdDays: REVIEW_BACKLOG_DAYS,
      },
    });
  }

  return flags;
}
