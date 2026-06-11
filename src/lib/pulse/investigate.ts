// The conditional web investigator: when a warn/critical flag opens, attach
// outside evidence cards (recent news) to its details. CODE-ONLY — the query
// is built from the rule key and company identity, the cards are the search
// engine's own titles/snippets, taint-screened before storage. No model call:
// a flag needs context, not narrative.

import { webSearch } from "@/lib/inbound/search";
import { findTaintedSegments } from "@/lib/inbound/verify";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import type { RuleKey } from "./rules";

export interface WebEvidenceCard {
  title: string;
  url: string;
  snippet: string;
}

// Rule-specific search angles; rules with no outside-world angle get none.
const QUERY_SUFFIX: Partial<Record<RuleKey, string>> = {
  runway_low: "funding round raise",
  burn_spike: "layoffs restructuring news",
  headcount_drop: "layoffs departures news",
  revenue_drop: "customers churn news",
  missed_cycles: "news",
};

export async function investigateFlag(flagId: string): Promise<number> {
  const db = createServiceClient();
  const { data: flag } = await db
    .from("pulse_flags")
    .select("id, rule_key, severity, details, pulse_companies(name, domain)")
    .eq("id", flagId)
    .maybeSingle();
  if (!flag) return 0;
  if (flag.severity === "watch") return 0;
  const details = (flag.details ?? {}) as Record<string, Json>;
  if (details.web) return 0; // already investigated

  const company = Array.isArray(flag.pulse_companies)
    ? flag.pulse_companies[0]
    : flag.pulse_companies;
  if (!company?.name) return 0;
  const suffix = QUERY_SUFFIX[flag.rule_key as RuleKey];
  if (!suffix) return 0;

  const query = [company.name, company.domain, suffix].filter(Boolean).join(" ");
  const results = await webSearch(query, { numResults: 4, recencyDays: 120 });

  // Taint-screen the engine's text before it can sit next to verified data.
  const cards: WebEvidenceCard[] = results
    .filter((r) => r.title && r.url)
    .filter((r) => findTaintedSegments([r.title, r.text]).length === 0)
    .slice(0, 3)
    .map((r) => ({ title: r.title.slice(0, 160), url: r.url, snippet: r.text.slice(0, 280) }));

  await db
    .from("pulse_flags")
    .update({ details: { ...details, web: cards } as unknown as Json })
    .eq("id", flagId);
  return cards.length;
}

// Investigate the open warn/critical flags of a company that have no cards yet.
export async function investigateOpenFlags(companyId: string): Promise<void> {
  const db = createServiceClient();
  const { data: flags } = await db
    .from("pulse_flags")
    .select("id, severity, details")
    .eq("pulse_company_id", companyId)
    .eq("status", "open")
    .in("severity", ["warn", "critical"]);
  for (const f of flags ?? []) {
    const details = (f.details ?? {}) as Record<string, unknown>;
    if (details.web) continue;
    try {
      await investigateFlag(f.id);
    } catch (e) {
      console.error(`[pulse/investigate] failed for flag ${f.id}:`, e);
    }
  }
}
