// The auto-entry confirmation policy: the ONLY code that may put an extracted
// observation into the ledger without a partner's click. Pure functions (the
// rubric.ts doctrine) so every boundary is pinned by pulse-extract-check.mts.
// Everything that fails here waits in review with a stated reason — a missing
// number is honest; a confidently wrong time series is not.

import type { MetricDef, MetricGrain } from "./metrics";

export const POLICY_VERSION = "pulse-policy.2026-06";

// USD moves at or below this are always history-consistent (relative checks
// are hypersensitive on small bases).
export const USD_DELTA_FLOOR = 50_000;
// Percent metrics are judged in absolute POINTS per grain step.
export const PCT_POINTS_PER_GRAIN = 20;
// Counts and months get small absolute floors (a 2-person team doubling is
// not a typo signal).
export const COUNT_DELTA_FLOOR = 5;
export const MONTHS_DELTA_FLOOR = 3;

export interface LedgerPoint {
  asOf: string; // ISO date
  value: number;
}

export interface ObservationForPolicy {
  metricKey: string;
  value: number | null;
  unit: string | null;
  periodStatus: "explicit" | "inferred" | "missing";
  asOf: string | null; // the date this value would be ledgered under
  // 'dictionary' = label resolved in code (built-in/custom/taught alias);
  // 'model' = the model proposed the key itself.
  keySource: "dictionary" | "model";
  voteCount: number; // passes that agreed on (value, period)
  grounded: boolean; // evidence passed the verbatim substring check
}

const GRAIN_DAYS: Record<MetricGrain, number> = {
  monthly: 30,
  quarterly: 91,
  annual: 365,
};

// Whole grain steps between two dates (>= 1 so a same-period restatement never
// divides by zero; restatements are screened separately anyway).
export function grainsBetween(prior: string, next: string, grain: MetricGrain | null): number {
  const ms = Math.abs(new Date(next).getTime() - new Date(prior).getTime());
  const days = ms / 86_400_000;
  const per = GRAIN_DAYS[grain ?? "monthly"];
  return Math.max(1, Math.round(days / per));
}

// Is this value a plausible continuation of the series? Relative move per
// grain step within the metric's threshold, with unit-appropriate absolute
// floors — and for USD, a hard "never more than doubled" absolute backstop so
// a long gap cannot launder a typo through grain scaling.
export function consistentWithHistory(
  value: number,
  asOf: string,
  prior: LedgerPoint,
  def: Pick<MetricDef, "unit" | "deltaReviewThreshold">,
  grain: MetricGrain | null,
): boolean {
  const delta = Math.abs(value - prior.value);
  const steps = grainsBetween(prior.asOf, asOf, grain);

  if (def.unit === "pct") return delta <= PCT_POINTS_PER_GRAIN * steps;
  if (def.unit === "count" && delta <= COUNT_DELTA_FLOOR) return true;
  if (def.unit === "months" && delta <= MONTHS_DELTA_FLOOR) return true;

  const relOk = delta <= Math.max(Math.abs(prior.value), 1) * def.deltaReviewThreshold * steps;
  if (def.unit !== "usd") return relOk;

  const absOk = delta <= USD_DELTA_FLOOR || delta <= Math.abs(prior.value);
  return relOk && absOk;
}

export interface PolicyDecision {
  autoEnter: boolean;
  reviewReason: string | null;
}

// The full gate. `history` is the LIVE ledger series for this company+metric
// (oldest -> newest); its existence proves a human confirmed the first point.
export function applyConfirmationPolicy(
  obs: ObservationForPolicy,
  history: LedgerPoint[],
  def: Pick<MetricDef, "unit" | "deltaReviewThreshold"> | null,
  grain: MetricGrain | null,
): PolicyDecision {
  if (obs.value == null || !obs.grounded) {
    return { autoEnter: false, reviewReason: "We could not verify this figure in the update." };
  }
  if (obs.keySource !== "dictionary" || !def) {
    return { autoEnter: false, reviewReason: "First time we have seen this metric name." };
  }
  if (obs.voteCount < 2) {
    return { autoEnter: false, reviewReason: "The readings of this figure disagreed." };
  }
  if (obs.periodStatus !== "explicit" || !obs.asOf) {
    return {
      autoEnter: false,
      reviewReason: "The update does not state which period this covers.",
    };
  }
  if (history.length === 0) {
    return { autoEnter: false, reviewReason: "First time we have seen this number." };
  }
  if (history.some((h) => h.asOf === obs.asOf)) {
    return {
      autoEnter: false,
      reviewReason: "This period already has a confirmed figure. Confirming will restate it.",
    };
  }
  const prior = history[history.length - 1];
  if (!consistentWithHistory(obs.value, obs.asOf, prior, def, grain)) {
    return { autoEnter: false, reviewReason: "This is a bigger move than usual for this metric." };
  }
  return { autoEnter: true, reviewReason: null };
}
