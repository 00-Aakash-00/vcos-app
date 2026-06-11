// Recompute one company's deterministic state: live ledger series -> E2B math
// (+ brief_audit_ref) -> rule engine -> flag reconciliation. Content-addressed:
// the E2B run no-ops when the ledger fingerprint is unchanged, but the rule
// pass ALWAYS runs (missed-cycle and backlog flags move with time, not data).

import { createHash } from "node:crypto";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { loadDictionary } from "./dictionary";
import { investigateOpenFlags } from "./investigate";
import { type LedgerMathInput, type LedgerMathOutput, runLedgerMath } from "./ledger-math";
import {
  type DesiredFlag,
  evaluateRules,
  PULSE_RULES_VERSION,
  type RestatementInput,
} from "./rules";
import { rebuildPulseWiki } from "./wiki";

type Db = ReturnType<typeof createServiceClient>;

interface LedgerRow {
  id: string;
  metric_key: string;
  as_of: string;
  value: number;
  unit: string;
  supersedes_entry_id: string | null;
  entered_at: string;
}

// Live rows (supersession collapsed) + the restatements the chains record.
// Generic so callers with wider row shapes (entered_by etc.) keep their type.
export function collapseLedger<T extends LedgerRow>(
  rows: T[],
): {
  live: T[];
  restatements: RestatementInput[];
} {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const superseded = new Set(
    rows.map((r) => r.supersedes_entry_id).filter((x): x is string => !!x),
  );
  const live = rows.filter((r) => !superseded.has(r.id));
  const restatements: RestatementInput[] = [];
  for (const r of rows) {
    if (!r.supersedes_entry_id) continue;
    const old = byId.get(r.supersedes_entry_id);
    if (!old) continue;
    restatements.push({
      metricKey: r.metric_key,
      asOf: r.as_of,
      oldValue: Number(old.value),
      newValue: Number(r.value),
      restatedAt: r.entered_at,
    });
  }
  return { live, restatements };
}

export function ledgerFingerprint(live: LedgerRow[]): string {
  const stable = live
    .map((r) => `${r.metric_key}|${r.as_of}|${r.value}|${r.unit}`)
    .sort()
    .join("\n");
  return createHash("sha256").update(stable).digest("hex");
}

async function reconcileFlags(db: Db, companyId: string, desired: DesiredFlag[]): Promise<void> {
  const { data: open } = await db
    .from("pulse_flags")
    .select("id, fingerprint")
    .eq("pulse_company_id", companyId)
    .eq("status", "open");
  const openByFp = new Map((open ?? []).map((f) => [f.fingerprint, f.id]));
  const desiredFps = new Set(desired.map((d) => d.fingerprint));

  // Resolve flags whose condition cleared. Acknowledged flags stay as the
  // partner left them; only OPEN flags auto-resolve.
  for (const [fp, id] of openByFp) {
    if (!desiredFps.has(fp)) {
      await db
        .from("pulse_flags")
        .update({ status: "resolved", resolved_at: new Date().toISOString() })
        .eq("id", id);
    }
  }

  // Open the new ones; the partial unique (company, fingerprint where open)
  // turns a racing duplicate into a 23505 no-op.
  for (const d of desired) {
    if (openByFp.has(d.fingerprint)) continue;
    const { error } = await db.from("pulse_flags").insert({
      pulse_company_id: companyId,
      rule_key: d.ruleKey,
      severity: d.severity,
      status: "open",
      fingerprint: d.fingerprint,
      details: { ...d.details, copy: d.copy } as Json,
      rules_version: PULSE_RULES_VERSION,
    });
    if (error && error.code !== "23505") {
      console.error(`[pulse/compute] flag insert failed for ${companyId}:`, error);
    }
  }
}

export interface RecomputeResult {
  computed: boolean; // false = fingerprint no-op (state reused)
  flags: number;
}

export async function recomputePulseCompany(companyId: string): Promise<RecomputeResult> {
  const db = createServiceClient();
  const { data: company, error } = await db
    .from("pulse_companies")
    .select("id, user_id, fund_id, status, cadence, cadence_due_days, last_update_at")
    .eq("id", companyId)
    .single();
  if (error || !company) throw error ?? new Error(`pulse_companies ${companyId} not found`);

  const { data: rows } = await db
    .from("pulse_ledger")
    .select("id, metric_key, as_of, value, unit, supersedes_entry_id, entered_at")
    .eq("pulse_company_id", companyId);
  const { live, restatements } = collapseLedger(
    (rows ?? []).map((r) => ({ ...r, value: Number(r.value) })),
  );
  const fingerprint = ledgerFingerprint(live);

  const { data: state } = await db
    .from("pulse_company_state")
    .select("ledger_fingerprint, computed")
    .eq("pulse_company_id", companyId)
    .maybeSingle();

  let computed: LedgerMathOutput | null = (state?.computed as LedgerMathOutput | null) ?? null;
  let ranE2b = false;
  if (live.length > 0 && state?.ledger_fingerprint !== fingerprint) {
    const dictionary = await loadDictionary(
      { userId: company.user_id, fundId: company.fund_id },
      companyId,
    );
    const input: LedgerMathInput = { metrics: {}, today: new Date().toISOString().slice(0, 10) };
    for (const r of live) {
      const def = dictionary.byKey.get(r.metric_key);
      const series = input.metrics[r.metric_key] ?? {
        unit: (def?.unit ?? r.unit) as LedgerMathInput["metrics"][string]["unit"],
        kind: def?.kind ?? "point_in_time",
        direction: def?.direction ?? "up",
        label: def?.label ?? r.metric_key,
        points: [],
      };
      series.points.push({ as_of: r.as_of, value: Number(r.value) });
      input.metrics[r.metric_key] = series;
    }
    for (const s of Object.values(input.metrics)) {
      s.points.sort((a, b) => a.as_of.localeCompare(b.as_of));
    }
    computed = await runLedgerMath(input);
    ranE2b = true;
    const { error: upErr } = await db.from("pulse_company_state").upsert(
      {
        pulse_company_id: companyId,
        computed: computed as unknown as Json,
        brief_audit_ref: (computed.audit ?? {}) as Json,
        ledger_fingerprint: fingerprint,
        computed_at: new Date().toISOString(),
      },
      { onConflict: "pulse_company_id" },
    );
    if (upErr) throw upErr;
  }

  // Rules always re-evaluate (time moves even when the ledger does not).
  const { data: pendingRows } = await db
    .from("pulse_observations")
    .select("created_at")
    .eq("pulse_company_id", companyId)
    .eq("needs_review", true)
    .is("reviewed_at", null)
    .order("created_at", { ascending: true });
  const desired = evaluateRules({
    computed,
    company: {
      status: company.status as "active" | "paused" | "exited",
      cadence: company.cadence as "monthly" | "quarterly",
      cadenceDueDays: company.cadence_due_days,
      lastUpdateAt: company.last_update_at,
    },
    review: {
      pending: pendingRows?.length ?? 0,
      oldestPendingAt: pendingRows?.[0]?.created_at ?? null,
    },
    restatements,
    now: new Date().toISOString(),
  });
  await reconcileFlags(db, companyId, desired);

  // Downstream of a ledger change: refresh the company wiki and attach web
  // evidence cards to any warn/critical flags that lack them. Both are
  // best-effort; the next recompute converges. A previously FAILED wiki also
  // retries here even when the ledger is stable, so a lint flake cannot park
  // the wiki forever.
  let wikiDue = ranE2b;
  if (!wikiDue && live.length > 0) {
    const { data: wiki } = await db
      .from("pulse_company_wiki")
      .select("status")
      .eq("pulse_company_id", companyId)
      .maybeSingle();
    wikiDue = wiki?.status === "failed";
  }
  if (wikiDue) {
    await rebuildPulseWiki(companyId).catch((e) =>
      console.error(`[pulse/compute] wiki rebuild failed for ${companyId}:`, e),
    );
  }
  if (desired.some((d) => d.severity !== "watch")) {
    await investigateOpenFlags(companyId).catch((e) =>
      console.error(`[pulse/compute] investigator failed for ${companyId}:`, e),
    );
  }

  return { computed: ranE2b, flags: desired.length };
}
