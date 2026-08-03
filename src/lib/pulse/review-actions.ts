"use server";

// Review-queue actions: the partner gate between extracted observations and
// the ledger. Confirm writes the ledger (with the supersession protocol for
// restatements), edit writes the HUMAN's value while the observation keeps the
// model's claim (both sides of the audit trail stay honest), reject never
// counts toward "seen before". Corrections teach company-scoped aliases.

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireVerified } from "@/lib/auth/queries";
import type { ActionResult } from "@/lib/inbound/deal-actions";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { normalizeAlias } from "./metrics";
import { kickPulseWork } from "./orchestrate";

type Db = ReturnType<typeof createServiceClient>;

interface VisibleObservation {
  id: string;
  update_id: string;
  pulse_company_id: string;
  user_id: string | null;
  fund_id: string | null;
  metric_key: string;
  value: number | null;
  unit: string | null;
  period_end: string | null;
  grain: string | null;
  as_of: string | null;
  status: string;
  needs_review: boolean;
  reviewed_at: string | null;
  votes: Json;
}

// Visibility via RLS + a write-role gate: personal scope is owner-only by RLS;
// fund scope requires a non-viewer membership.
async function authorizeObservation(
  observationId: string,
): Promise<{ ok: true; obs: VisibleObservation; userId: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };
  // Server Actions resolve by action ID, not by URL, so the proxy's email gate
  // never runs for them. Every entry point re-checks the claim itself.
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  const { data: obs } = await supabase
    .from("pulse_observations")
    .select(
      "id, update_id, pulse_company_id, user_id, fund_id, metric_key, value, unit, period_end, grain, as_of, status, needs_review, reviewed_at, votes",
    )
    .eq("id", observationId)
    .maybeSingle();
  if (!obs) return { ok: false, error: "Observation not found." };

  if (obs.fund_id) {
    const { data: member } = await supabase
      .from("fund_members")
      .select("role")
      .eq("fund_id", obs.fund_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!member || member.role === "viewer") {
      return { ok: false, error: "Only fund members can review figures. Viewers are read-only." };
    }
  }
  return { ok: true, obs: obs as VisibleObservation, userId: user.id };
}

// The live ledger entry for (company, metric, as_of), if any — the row no
// other entry supersedes. Confirming over it appends a superseding entry.
async function findLiveEntry(
  svc: Db,
  companyId: string,
  metricKey: string,
  asOf: string,
): Promise<string | null> {
  const { data: rows } = await svc
    .from("pulse_ledger")
    .select("id, supersedes_entry_id")
    .eq("pulse_company_id", companyId)
    .eq("metric_key", metricKey)
    .eq("as_of", asOf);
  if (!rows || rows.length === 0) return null;
  const superseded = new Set(rows.map((r) => r.supersedes_entry_id).filter(Boolean));
  return rows.find((r) => !superseded.has(r.id))?.id ?? null;
}

export interface ConfirmEdits {
  value?: number;
  unit?: "usd" | "pct" | "count" | "months";
  asOf?: string; // ISO date the figure is ledgered under
  grain?: "monthly" | "quarterly" | "annual" | null;
  metricKey?: string; // re-map (teaches a company alias)
}

// Confirm one observation into the ledger, optionally with corrections. The
// ledger entry records WHO (entered_by = user id) and traces to the
// observation; a same-period entry is superseded, never overwritten.
export async function confirmObservation(
  observationId: string,
  edits: ConfirmEdits = {},
): Promise<ActionResult> {
  const auth = await authorizeObservation(observationId);
  if (!auth.ok) return auth;
  const { obs, userId } = auth;
  if (obs.status === "confirmed" || obs.status === "rejected") {
    return { ok: false, error: "This figure has already been reviewed." };
  }

  const value = edits.value ?? obs.value;
  const unit = edits.unit ?? obs.unit;
  const asOf = edits.asOf ?? obs.as_of ?? obs.period_end;
  const metricKey = edits.metricKey ?? obs.metric_key;
  if (value == null || !Number.isFinite(value)) {
    return { ok: false, error: "Set a value before confirming." };
  }
  if (!unit) return { ok: false, error: "Set a unit before confirming." };
  if (!asOf) return { ok: false, error: "Set the period or date this figure covers." };

  const svc = createServiceClient();

  // The review fence: claim the observation BEFORE writing the ledger, so two
  // concurrent confirms (double-click, bulk racing a single) cannot both write
  // a ledger row. Zero rows = someone else reviewed it first.
  const { data: claimed } = await svc
    .from("pulse_observations")
    .update({
      status: "confirmed",
      needs_review: false,
      reviewed_by: userId,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", observationId)
    .in("status", ["found", "inferred", "missing"])
    .select("id");
  if ((claimed?.length ?? 0) === 0) {
    return { ok: false, error: "This figure has already been reviewed." };
  }

  // Re-mapped to a different key: only real dictionary/custom keys may enter
  // the ledger, and the correction teaches a company alias for next time.
  if (metricKey !== obs.metric_key) {
    const votes = (obs.votes ?? {}) as { label?: string };
    const label = typeof votes.label === "string" ? votes.label : obs.metric_key;
    const { error: aliasErr } = await svc.from("pulse_metric_aliases").insert({
      user_id: obs.user_id,
      fund_id: obs.fund_id,
      pulse_company_id: obs.pulse_company_id,
      alias_norm: normalizeAlias(label),
      metric_key: metricKey,
      taught_by: userId,
    });
    if (aliasErr && aliasErr.code !== "23505") {
      console.error("[pulse/review] alias teach failed:", aliasErr);
    }
  }

  const liveId = await findLiveEntry(svc, obs.pulse_company_id, metricKey, asOf);
  const { error: ledErr } = await svc.from("pulse_ledger").insert({
    pulse_company_id: obs.pulse_company_id,
    metric_key: metricKey,
    as_of: asOf,
    value,
    unit,
    observation_id: obs.id,
    entered_by: userId,
    supersedes_entry_id: liveId,
  });
  if (ledErr) {
    // Roll the fence back so the figure stays reviewable instead of reading
    // confirmed with no ledger row behind it.
    const { error: rollbackErr } = await svc
      .from("pulse_observations")
      .update({ status: obs.status, needs_review: true, reviewed_by: null, reviewed_at: null })
      .eq("id", observationId);
    if (rollbackErr) {
      console.error(
        `[pulse/review] fence rollback failed for ${observationId} (figure reads confirmed without a ledger row):`,
        rollbackErr,
      );
    }
    return { ok: false, error: "Could not write the ledger." };
  }

  // Period/grain corrections are cosmetic next to the ledger row (the
  // authority); a 23505 against a sibling observation of the same
  // update+metric+as_of is tolerated by simply not moving the period.
  if (edits.asOf || edits.grain !== undefined) {
    const { error: obsErr } = await svc
      .from("pulse_observations")
      .update({
        ...(edits.asOf ? { as_of: edits.asOf } : {}),
        ...(edits.grain !== undefined ? { grain: edits.grain } : {}),
      })
      .eq("id", observationId);
    if (obsErr && obsErr.code !== "23505") {
      console.error("[pulse/review] observation period update failed:", obsErr);
    }
  }

  // The ledger moved: hand the recompute (E2B + rules + flags) to the cron
  // route's budget; the minutely sweep is the guarantee.
  after(() => kickPulseWork({ pulseCompanyId: obs.pulse_company_id }));

  revalidatePath("/pulse");
  revalidatePath(`/pulse/${obs.pulse_company_id}`);
  return { ok: true, data: undefined };
}

// Reject: the model's claim was wrong or irrelevant. Never enters the ledger,
// never counts as "seen before".
export async function rejectObservation(observationId: string): Promise<ActionResult> {
  const auth = await authorizeObservation(observationId);
  if (!auth.ok) return auth;
  const { obs, userId } = auth;
  if (obs.status === "confirmed" || obs.status === "rejected") {
    return { ok: false, error: "This figure has already been reviewed." };
  }

  // The same fence as confirm: a reject racing a concurrent confirm must not
  // flip a CONFIRMED observation to rejected while its ledger row survives.
  const svc = createServiceClient();
  const { data: claimed, error } = await svc
    .from("pulse_observations")
    .update({
      status: "rejected",
      needs_review: false,
      reviewed_by: userId,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", observationId)
    .in("status", ["found", "inferred", "missing"])
    .select("id");
  if (error) return { ok: false, error: "Could not update the figure." };
  if ((claimed?.length ?? 0) === 0) {
    return { ok: false, error: "This figure has already been reviewed." };
  }

  revalidatePath("/pulse");
  revalidatePath(`/pulse/${obs.pulse_company_id}`);
  return { ok: true, data: undefined };
}

// Confirm every cleanly-confirmable pending observation of one update in one
// click. Rows that still need edits (no value, no period, unknown metric) are
// left in the queue and reported back.
export async function confirmUpdateObservations(
  updateId: string,
): Promise<ActionResult<{ confirmed: number; remaining: number }>> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("pulse_observations")
    .select("id, value, unit, as_of, period_end, metric_key, votes, status, needs_review")
    .eq("update_id", updateId)
    .eq("needs_review", true)
    .is("reviewed_at", null);
  if (!rows || rows.length === 0) return { ok: true, data: { confirmed: 0, remaining: 0 } };

  let confirmed = 0;
  let remaining = 0;
  for (const r of rows) {
    const keySource = ((r.votes ?? {}) as { keySource?: string }).keySource;
    const confirmable =
      r.value != null &&
      r.unit != null &&
      (r.as_of ?? r.period_end) != null &&
      keySource === "dictionary";
    if (!confirmable) {
      remaining++;
      continue;
    }
    const res = await confirmObservation(r.id);
    if (res.ok) confirmed++;
    else remaining++;
  }
  revalidatePath("/pulse");
  return { ok: true, data: { confirmed, remaining } };
}
