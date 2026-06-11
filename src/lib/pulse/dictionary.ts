// The effective metric dictionary for ONE company at extraction time: built-ins
// (metrics.ts) overlaid by the scope's custom rows, with alias resolution at
// company > fund > built-in precedence. Resolution is CODE — the model proposes,
// the dictionary disposes. Pure builders here; the loader composes DB rows.

import { createServiceClient } from "@/lib/supabase/service";
import {
  BUILT_IN_METRICS,
  type MetricDef,
  type MetricDirection,
  type MetricGrain,
  type MetricKind,
  type MetricUnit,
  normalizeAlias,
  PULSE_METRICS_VERSION,
} from "./metrics";

export type MetricSource = "built_in" | "custom";
export type AliasVia = "company_alias" | "fund_alias" | "metric";

export interface EffectiveMetric extends MetricDef {
  source: MetricSource;
}

export interface CustomMetricRow {
  key: string;
  label: string;
  unit: string;
  kind: string;
  direction: string;
  aliases: unknown;
  status: string;
  delta_review_threshold: number | null;
}

export interface AliasRow {
  alias_norm: string;
  metric_key: string;
  pulse_company_id: string | null;
}

export interface PulseDictionary {
  metrics: EffectiveMetric[];
  byKey: Map<string, EffectiveMetric>;
  resolve(label: string): { key: string; via: AliasVia } | null;
  promptLines(): string;
  version: string;
}

const asStringArray = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];

const UNITS: MetricUnit[] = ["usd", "pct", "count", "months"];
const KINDS: MetricKind[] = ["point_in_time", "flow"];

// Pure merge: built-ins overlaid by customs (a custom row with a built-in key
// overrides it; status 'retired' removes the key from the active list without
// touching stored data). Alias precedence: company-taught > fund-taught >
// the metric's own alias list.
export function buildDictionary(opts: {
  customs: CustomMetricRow[];
  aliases: AliasRow[];
  companyId: string;
}): PulseDictionary {
  const merged = new Map<string, { def: EffectiveMetric; retired: boolean }>();
  for (const def of BUILT_IN_METRICS) {
    merged.set(def.key, { def: { ...def, source: "built_in" }, retired: false });
  }
  for (const row of opts.customs) {
    const base = merged.get(row.key)?.def;
    const unit = UNITS.includes(row.unit as MetricUnit) ? (row.unit as MetricUnit) : "usd";
    const kind = KINDS.includes(row.kind as MetricKind)
      ? (row.kind as MetricKind)
      : "point_in_time";
    merged.set(row.key, {
      def: {
        key: row.key,
        label: row.label,
        unit,
        kind,
        direction: (row.direction === "down" ? "down" : "up") as MetricDirection,
        grains:
          base?.grains ??
          (kind === "flow" ? (["monthly", "quarterly", "annual"] as MetricGrain[]) : []),
        aliases: [...new Set([...(base?.aliases ?? []), ...asStringArray(row.aliases)])],
        conflictsWith: base?.conflictsWith ?? [],
        deltaReviewThreshold: row.delta_review_threshold ?? base?.deltaReviewThreshold ?? 0.3,
        description: base?.description ?? `${row.label}, as the fund defines it.`,
        source: "custom",
      },
      retired: row.status === "retired",
    });
  }

  const metrics = [...merged.values()].filter((m) => !m.retired).map((m) => m.def);
  const byKey = new Map(metrics.map((m) => [m.key, m]));

  // Alias indexes, most-specific first.
  const companyAliases = new Map<string, string>();
  const fundAliases = new Map<string, string>();
  for (const a of opts.aliases) {
    if (!byKey.has(a.metric_key)) continue; // alias to a retired/unknown key is dead
    if (a.pulse_company_id && a.pulse_company_id !== opts.companyId) continue; // another company's idiom
    const target = a.pulse_company_id ? companyAliases : fundAliases;
    target.set(normalizeAlias(a.alias_norm), a.metric_key);
  }
  const metricAliases = new Map<string, string>();
  for (const m of metrics) {
    for (const al of m.aliases) metricAliases.set(normalizeAlias(al), m.key);
    metricAliases.set(normalizeAlias(m.label), m.key);
    metricAliases.set(normalizeAlias(m.key), m.key);
  }

  const resolve = (label: string): { key: string; via: AliasVia } | null => {
    const n = normalizeAlias(label);
    if (!n) return null;
    const c = companyAliases.get(n);
    if (c) return { key: c, via: "company_alias" };
    const f = fundAliases.get(n);
    if (f) return { key: f, via: "fund_alias" };
    const m = metricAliases.get(n);
    if (m) return { key: m, via: "metric" };
    return null;
  };

  const promptLines = () =>
    metrics
      .map(
        (m) =>
          `- ${m.key} (${m.label}; unit ${m.unit}${m.kind === "flow" ? "; needs a period" : "; a point-in-time figure"}): ${m.description}`,
      )
      .join("\n");

  return { metrics, byKey, resolve, promptLines, version: PULSE_METRICS_VERSION };
}

// Load the scope's customs + taught aliases and build the company dictionary.
export async function loadDictionary(
  scope: { userId: string | null; fundId: string | null },
  companyId: string,
): Promise<PulseDictionary> {
  const db = createServiceClient();
  let metricsQuery = db
    .from("pulse_metrics")
    .select("key, label, unit, kind, direction, aliases, status, delta_review_threshold");
  metricsQuery = scope.fundId
    ? metricsQuery.eq("fund_id", scope.fundId)
    : metricsQuery.eq("user_id", scope.userId ?? "");
  let aliasQuery = db
    .from("pulse_metric_aliases")
    .select("alias_norm, metric_key, pulse_company_id")
    .or(`pulse_company_id.eq.${companyId},pulse_company_id.is.null`);
  aliasQuery = scope.fundId
    ? aliasQuery.eq("fund_id", scope.fundId)
    : aliasQuery.eq("user_id", scope.userId ?? "");

  const [{ data: customs }, { data: aliases }] = await Promise.all([metricsQuery, aliasQuery]);
  return buildDictionary({
    customs: (customs ?? []) as CustomMetricRow[],
    aliases: (aliases ?? []) as AliasRow[],
    companyId,
  });
}
