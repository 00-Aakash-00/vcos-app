// The built-in Pulse metric dictionary: the ONLY metrics extraction may map to
// out of the box (the rubric.ts doctrine: the dictionary versions with code,
// never with a model). Fund customs and partner-taught aliases live in
// pulse_metrics / pulse_metric_aliases and are merged at extraction time with
// precedence company alias > fund alias > built-in. Anything an update says
// that maps to nothing on the effective list waits in review; it never mints a
// ledger key on its own.

export type MetricUnit = "usd" | "pct" | "count" | "months";
export type MetricKind = "point_in_time" | "flow";
export type MetricGrain = "monthly" | "quarterly" | "annual";
export type MetricDirection = "up" | "down"; // which way is good news

export interface MetricDef {
  key: string;
  label: string;
  unit: MetricUnit;
  kind: MetricKind;
  direction: MetricDirection;
  /** Grains that make sense for this metric; [] for point-in-time snapshots. */
  grains: MetricGrain[];
  /** Normalized alias strings (see normalizeAlias). */
  aliases: string[];
  /**
   * Keys this metric must NEVER be silently cross-mapped with. The classic
   * trap: bare "revenue" is not ARR is not MRR. A mention that could be either
   * side of a conflict pair without an explicit qualifier goes to review.
   */
  conflictsWith: string[];
  /**
   * Fractional change PER GRAIN STEP beyond which a clean extraction still
   * goes to review instead of auto-entering the ledger (typo defense).
   */
  deltaReviewThreshold: number;
  /** One line injected into the extraction prompt to pin semantics. */
  description: string;
}

export const PULSE_METRICS_VERSION = "pulse-metrics.2026-06";

export const BUILT_IN_METRICS: MetricDef[] = [
  {
    key: "arr",
    label: "ARR",
    unit: "usd",
    kind: "point_in_time",
    direction: "up",
    grains: [],
    aliases: [
      "arr",
      "annual recurring revenue",
      "annualized recurring revenue",
      "annualised recurring revenue",
    ],
    conflictsWith: ["mrr", "revenue"],
    deltaReviewThreshold: 0.3,
    description:
      "Annual recurring revenue as a point-in-time run rate. Only when the update says ARR or annual recurring revenue explicitly.",
  },
  {
    key: "mrr",
    label: "MRR",
    unit: "usd",
    kind: "point_in_time",
    direction: "up",
    grains: [],
    aliases: ["mrr", "monthly recurring revenue"],
    conflictsWith: ["arr", "revenue"],
    deltaReviewThreshold: 0.3,
    description:
      "Monthly recurring revenue as a point-in-time run rate. Only when the update says MRR or monthly recurring revenue explicitly.",
  },
  {
    key: "revenue",
    label: "Revenue",
    unit: "usd",
    kind: "flow",
    direction: "up",
    grains: ["monthly", "quarterly", "annual"],
    aliases: ["revenue", "net revenue", "gaap revenue", "total revenue", "sales"],
    conflictsWith: ["arr", "mrr"],
    deltaReviewThreshold: 0.3,
    description:
      "Recognized revenue for a stated period. Bare 'revenue' with no period is ambiguous: record it with the period missing, never as ARR or MRR.",
  },
  {
    key: "burn",
    label: "Net burn",
    unit: "usd",
    kind: "flow",
    direction: "down",
    grains: ["monthly", "quarterly"],
    aliases: ["burn", "net burn", "cash burn", "burn rate", "monthly burn"],
    conflictsWith: [],
    deltaReviewThreshold: 0.5,
    description:
      "Net cash burned over a stated period (spend minus inflows). Positive number = cash leaving.",
  },
  {
    key: "cash",
    label: "Cash",
    unit: "usd",
    kind: "point_in_time",
    direction: "up",
    grains: [],
    aliases: [
      "cash",
      "cash balance",
      "cash on hand",
      "cash position",
      "bank balance",
      "cash in bank",
    ],
    conflictsWith: [],
    deltaReviewThreshold: 0.4,
    description: "Cash and equivalents in the bank as of a date.",
  },
  {
    key: "runway",
    label: "Runway",
    unit: "months",
    kind: "point_in_time",
    direction: "up",
    grains: [],
    aliases: ["runway", "cash runway", "months of runway"],
    conflictsWith: [],
    deltaReviewThreshold: 0.4,
    description:
      "Months of runway as stated by the founder. (Pulse also computes implied runway from cash and burn separately; this is the founder's own figure.)",
  },
  {
    key: "headcount",
    label: "Headcount",
    unit: "count",
    kind: "point_in_time",
    direction: "up",
    grains: [],
    aliases: [
      "headcount",
      "head count",
      "team size",
      "employees",
      "fte",
      "ftes",
      "full time employees",
    ],
    conflictsWith: [],
    deltaReviewThreshold: 0.25,
    description: "Total team size as of a date.",
  },
  {
    key: "churn_pct",
    label: "Churn",
    unit: "pct",
    kind: "flow",
    direction: "down",
    grains: ["monthly", "quarterly", "annual"],
    aliases: ["churn", "churn rate", "gross churn", "logo churn", "customer churn"],
    conflictsWith: ["ndr_pct"],
    deltaReviewThreshold: 0.5,
    description: "Customer or revenue churn for a stated period, as a percentage.",
  },
  {
    key: "ndr_pct",
    label: "Net dollar retention",
    unit: "pct",
    kind: "flow",
    direction: "up",
    grains: ["monthly", "quarterly", "annual"],
    aliases: ["ndr", "nrr", "net dollar retention", "net revenue retention", "net retention"],
    conflictsWith: ["churn_pct"],
    deltaReviewThreshold: 0.3,
    description:
      "Net dollar (revenue) retention for a stated period, as a percentage. 100 means flat.",
  },
  {
    key: "new_customers",
    label: "New customers",
    unit: "count",
    kind: "flow",
    direction: "up",
    grains: ["monthly", "quarterly"],
    aliases: ["new customers", "new logos", "customers added", "new clients", "logos added"],
    conflictsWith: [],
    deltaReviewThreshold: 0.5,
    description: "Customers or logos added over a stated period.",
  },
];

export const builtInByKey: ReadonlyMap<string, MetricDef> = new Map(
  BUILT_IN_METRICS.map((m) => [m.key, m]),
);

// Alias normalization: the single equality used everywhere an alias is stored,
// taught, or looked up. Lowercase, strip everything but letters/digits/spaces,
// collapse whitespace.
export function normalizeAlias(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const builtInAliasIndex: ReadonlyMap<string, string> = new Map(
  BUILT_IN_METRICS.flatMap((m) => m.aliases.map((a) => [normalizeAlias(a), m.key] as const)),
);

/** Built-in alias lookup (normalized). Customs/taught aliases are merged upstream. */
export function builtInKeyForAlias(alias: string): string | null {
  return builtInAliasIndex.get(normalizeAlias(alias)) ?? null;
}

export const METRIC_UNIT_LABELS: Record<MetricUnit, string> = {
  usd: "$",
  pct: "%",
  count: "#",
  months: "months",
};

export const METRIC_GRAIN_LABELS: Record<MetricGrain, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  annual: "Annual",
};
