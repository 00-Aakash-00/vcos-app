// The pulse wiki: one maintained markdown artifact per portfolio company (the
// clarity_company_wiki pattern), rebuilt when the ledger moves. Inputs are
// VERIFIED material only — confirmed-cell quotes, the ledger index, computed
// state, open flags — never raw founder text, so nothing unvetted can lodge
// itself in long-term memory. The brief writer reads it for continuity across
// weeks; the no-flicker status protocol matches Clarity's.

import { generateDeepText } from "@/lib/ai/sdk";
import { cleanDashes, sanitizeModelText } from "@/lib/clarity/text";
import { createServiceClient } from "@/lib/supabase/service";
import { lintPulseProse } from "./audit";
import type { LedgerMathOutput } from "./ledger-math";

export async function rebuildPulseWiki(companyId: string): Promise<void> {
  const db = createServiceClient();
  const [{ data: company }, { data: state }, { data: confirmed }, { data: flags }] =
    await Promise.all([
      db
        .from("pulse_companies")
        .select("name, cadence, invested_at")
        .eq("id", companyId)
        .maybeSingle(),
      db
        .from("pulse_company_state")
        .select("computed")
        .eq("pulse_company_id", companyId)
        .maybeSingle(),
      db
        .from("pulse_observations")
        .select("metric_key, evidence, as_of")
        .eq("pulse_company_id", companyId)
        .eq("status", "confirmed")
        .not("evidence", "is", null)
        .order("as_of", { ascending: true })
        .limit(60),
      db
        .from("pulse_flags")
        .select("severity, details")
        .eq("pulse_company_id", companyId)
        .eq("status", "open"),
    ]);
  if (!company) return;

  // No-flicker: mark building while KEEPING the previous markdown rendered.
  await db
    .from("pulse_company_wiki")
    .upsert(
      { pulse_company_id: companyId, status: "building" },
      { onConflict: "pulse_company_id" },
    );

  const computed = (state?.computed as LedgerMathOutput | null) ?? null;
  const ledgerIndex = computed
    ? Object.values(computed.metrics)
        .filter((s) => s.latest)
        .map(
          (s) =>
            `- ${s.label}: ${s.latest?.value}${s.unit === "pct" ? "%" : ""} as of ${s.latest?.as_of} (${s.points} confirmed point${s.points === 1 ? "" : "s"})`,
        )
        .join("\n")
    : "";
  const quotes = ((confirmed ?? []) as { evidence: string | null; as_of: string | null }[])
    .map((o) => (o.evidence ? `- (${o.as_of ?? "undated"}) "${o.evidence}"` : null))
    .filter((x): x is string => !!x)
    .join("\n");
  const flagLines = ((flags ?? []) as { severity: string; details: { copy?: string } | null }[])
    .map((f) => (f.details?.copy ? `- [${f.severity}] ${f.details.copy}` : null))
    .filter((x): x is string => !!x)
    .join("\n");

  const { text } = await generateDeepText({
    system:
      "You maintain a terse factual knowledge page about a portfolio company for a venture fund. Output ONLY markdown. Describe, never advise.",
    prompt: `Rebuild the knowledge page for ${company.name}.

VERIFIED MATERIAL (all you may use):

Ledger index:
${ledgerIndex || "(no confirmed figures yet)"}

Confirmed founder statements (verbatim, dated):
${quotes || "(none)"}

Open flags:
${flagLines || "(none)"}

Write EXACTLY these sections:
## Overview
Two or three sentences on where the company stands per the confirmed data.
## What we know
Grouped factual notes drawn from the statements and ledger, with dates. Quote verbatim in double quotes when quoting.
## Open questions
What the confirmed data cannot answer yet (missing metrics, stale series, unstated periods).

Rules: every number and quote must come from the material above exactly as written; no advice; no em dashes; under 350 words.`,
    maxOutputTokens: 6_000,
  });

  const markdown = cleanDashes(sanitizeModelText(text)).trim();
  if (markdown && lintPulseProse(markdown)) {
    const summary = markdown
      .split("\n")
      .find((l) => l.trim() && !l.startsWith("#"))
      ?.slice(0, 200);
    await db
      .from("pulse_company_wiki")
      .update({ markdown, summary: summary ?? null, status: "ready" })
      .eq("pulse_company_id", companyId);
  } else {
    // Keep the prior wiki readable; just mark the failure.
    await db
      .from("pulse_company_wiki")
      .update({ status: "failed" })
      .eq("pulse_company_id", companyId);
  }
}
