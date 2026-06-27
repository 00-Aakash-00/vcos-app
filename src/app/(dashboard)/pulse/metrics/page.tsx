import type { Metadata } from "next";
import { Suspense } from "react";
import { TableSkeleton } from "@/components/dashboard/skeletons";
import { MetricsCard } from "@/components/pulse/metrics-card";
import { getActiveContext } from "@/lib/funds/context";
import { buildDictionary, type CustomMetricRow } from "@/lib/pulse/dictionary";
import { BUILT_IN_METRICS } from "@/lib/pulse/metrics";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Metrics · Pulse",
  description: "The metric list Pulse records against.",
};

export default function PulseMetricsPage() {
  return (
    <Suspense fallback={<TableSkeleton />}>
      <PulseMetricsContent />
    </Suspense>
  );
}

async function PulseMetricsContent() {
  const supabase = await createClient();
  const { context } = await getActiveContext();

  let metricsQuery = supabase
    .from("pulse_metrics")
    .select("key, label, unit, kind, direction, aliases, status, delta_review_threshold");
  metricsQuery =
    context.kind === "fund"
      ? metricsQuery.eq("fund_id", context.fund.id)
      : metricsQuery.is("fund_id", null);
  const { data: customs } = await metricsQuery;

  const dictionary = buildDictionary({
    customs: (customs ?? []) as CustomMetricRow[],
    aliases: [],
    companyId: "none",
  });

  // Retired keys are absent from the dictionary; recover them for the toggle list.
  const retiredKeys = new Set(
    ((customs ?? []) as CustomMetricRow[]).filter((c) => c.status === "retired").map((c) => c.key),
  );
  const rows = [
    ...dictionary.metrics.map((m) => ({
      key: m.key,
      label: m.label,
      unit: m.unit,
      kind: m.kind,
      aliases: m.aliases,
      source: m.source,
      retired: false,
    })),
    ...BUILT_IN_METRICS.filter((m) => retiredKeys.has(m.key)).map((m) => ({
      key: m.key,
      label: m.label,
      unit: m.unit,
      kind: m.kind,
      aliases: m.aliases,
      source: "built_in" as const,
      retired: true,
    })),
    ...((customs ?? []) as CustomMetricRow[])
      .filter((c) => c.status === "retired" && !BUILT_IN_METRICS.some((m) => m.key === c.key))
      .map((c) => ({
        key: c.key,
        label: c.label,
        unit: c.unit as "usd" | "pct" | "count" | "months",
        kind: c.kind as "point_in_time" | "flow",
        aliases: Array.isArray(c.aliases)
          ? (c.aliases as unknown[]).filter((a): a is string => typeof a === "string")
          : [],
        source: "custom" as const,
        retired: true,
      })),
  ];

  return <MetricsCard rows={rows} />;
}
