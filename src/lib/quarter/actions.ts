"use server";

// Server actions for Quarter Close setup and the quarterly loop: vehicle
// creation, the LP roster, the append-only cash-flow record (fingerprinted,
// idempotent re-import), positions + events, and partner marks. Reads go
// through the authenticated client (RLS is the visibility gate); qc_* writes
// go through the service role (clients have no write policy). Fund-scoped
// writes require a non-viewer membership (the pulse actions doctrine).
// Marks are partner-entered ONLY: entered_by is the signed-in user, always.

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { ActionResult } from "@/lib/inbound/deal-actions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getVehicle } from "./queries";
import { revalidateVista } from "./revalidate";

async function currentUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

// Writes to fund-scoped rows require a non-viewer membership. Personal-scope
// rows are owner-only by RLS visibility already.
async function writeAccessError(fundId: string | null): Promise<string | null> {
  const supabase = await createClient();
  const user = await currentUser();
  if (!user) return "Not signed in.";
  // Server Actions resolve by action ID, not by URL, so the proxy's email gate
  // never runs for them. Checked above the personal-scope exit because every
  // action in this file funnels through here (directly or via
  // vehicleWriteGate), which makes this the one place that covers them all.
  if (user.app_metadata?.email_otp_verified !== true) {
    return "Verify your email address to continue.";
  }
  if (!fundId) return null;
  const { data: member } = await supabase
    .from("fund_members")
    .select("role")
    .eq("fund_id", fundId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!member || member.role === "viewer") {
    return "Only fund members can do this. Viewers are read-only.";
  }
  return null;
}

// Visibility + write gate for an existing vehicle: the authenticated client
// must SEE it (RLS), and fund-scoped vehicles need a non-viewer role.
async function vehicleWriteGate(
  qcFundId: string,
): Promise<{ error: string } | { error: null; fundId: string | null }> {
  const supabase = await createClient();
  const { data: vehicle } = await supabase
    .from("qc_funds")
    .select("id, user_id, fund_id")
    .eq("id", qcFundId)
    .maybeSingle();
  if (!vehicle) return { error: "Fund not found." };
  const accessErr = await writeAccessError(vehicle.fund_id);
  if (accessErr) return { error: accessErr };
  return { error: null, fundId: vehicle.fund_id };
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

// ---- Vehicle ---------------------------------------------------------------

export async function createVehicle(input: {
  scope: { kind: "personal" } | { kind: "fund"; fundId: string };
  name: string;
  vintageYear: number | null;
  firstCloseDate: string;
  committedNote?: string;
  gpEntityName: string | null;
  adminName: string | null;
}): Promise<ActionResult<string>> {
  const user = await currentUser();
  if (!user) return { ok: false, error: "Not signed in." };
  const fundId = input.scope.kind === "fund" ? input.scope.fundId : null;
  const accessErr = await writeAccessError(fundId);
  if (accessErr) return { ok: false, error: accessErr };
  if (!input.name.trim()) return { ok: false, error: "The fund needs a name." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.firstCloseDate)) {
    return { ok: false, error: "First close needs a date." };
  }

  const svc = createServiceClient();
  const { data, error } = await svc
    .from("qc_funds")
    .insert({
      user_id: fundId ? null : user.id,
      fund_id: fundId,
      name: input.name.trim(),
      vintage_year: input.vintageYear,
      first_close_date: input.firstCloseDate,
      gp_entity_name: input.gpEntityName?.trim() || null,
      admin_name: input.adminName?.trim() || null,
    })
    .select("id")
    .single();
  if (error || !data) return { ok: false, error: error?.message ?? "Could not create the fund." };
  revalidateVista();
  return { ok: true, data: data.id };
}

export async function updateVehicle(
  qcFundId: string,
  patch: {
    name?: string;
    vintageYear?: number | null;
    adminName?: string | null;
    gpEntityName?: string | null;
  },
): Promise<ActionResult<null>> {
  const gate = await vehicleWriteGate(qcFundId);
  if (gate.error) return { ok: false, error: gate.error };
  const svc = createServiceClient();
  const { error } = await svc
    .from("qc_funds")
    .update({
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.vintageYear !== undefined ? { vintage_year: patch.vintageYear } : {}),
      ...(patch.adminName !== undefined ? { admin_name: patch.adminName?.trim() || null } : {}),
      ...(patch.gpEntityName !== undefined
        ? { gp_entity_name: patch.gpEntityName?.trim() || null }
        : {}),
    })
    .eq("id", qcFundId);
  if (error) return { ok: false, error: error.message };
  revalidateVista();
  return { ok: true, data: null };
}

// ---- LP roster ---------------------------------------------------------------

export interface LpRosterRow {
  name: string;
  kind: "individual" | "institution" | "fund_of_funds" | "gp_commit";
  committedUsd: number;
  email?: string | null;
}

export async function addLps(qcFundId: string, rows: LpRosterRow[]): Promise<ActionResult<number>> {
  const gate = await vehicleWriteGate(qcFundId);
  if (gate.error) return { ok: false, error: gate.error };
  const clean = rows
    .map((r) => ({
      qc_fund_id: qcFundId,
      name: r.name.trim(),
      kind: r.kind,
      committed_usd: r.committedUsd,
      email: r.email?.trim() || null,
    }))
    .filter((r) => r.name && Number.isFinite(r.committed_usd) && r.committed_usd > 0);
  if (clean.length === 0) return { ok: false, error: "No usable LP rows." };

  // Duplicate names make flows and statements unmatchable — refuse early.
  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("qc_lps")
    .select("name")
    .eq("qc_fund_id", qcFundId);
  const seen = new Set((existing ?? []).map((l) => norm(l.name)));
  for (const r of clean) {
    if (seen.has(norm(r.name)))
      return { ok: false, error: `"${r.name}" is already on the roster.` };
    seen.add(norm(r.name));
  }

  const svc = createServiceClient();
  const { error } = await svc.from("qc_lps").insert(clean);
  if (error) return { ok: false, error: error.message };
  revalidateVista();
  return { ok: true, data: clean.length };
}

export async function updateLp(
  lpId: string,
  patch: {
    name?: string;
    committedUsd?: number;
    kind?: LpRosterRow["kind"];
    email?: string | null;
  },
): Promise<ActionResult<null>> {
  const supabase = await createClient();
  const { data: lp } = await supabase
    .from("qc_lps")
    .select("id, qc_fund_id")
    .eq("id", lpId)
    .maybeSingle();
  if (!lp) return { ok: false, error: "LP not found." };
  const gate = await vehicleWriteGate(lp.qc_fund_id);
  if (gate.error) return { ok: false, error: gate.error };
  const svc = createServiceClient();
  const { error } = await svc
    .from("qc_lps")
    .update({
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.committedUsd !== undefined ? { committed_usd: patch.committedUsd } : {}),
      ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
      ...(patch.email !== undefined ? { email: patch.email?.trim() || null } : {}),
    })
    .eq("id", lpId);
  if (error) return { ok: false, error: error.message };
  revalidateVista();
  return { ok: true, data: null };
}

export async function deleteLp(lpId: string): Promise<ActionResult<null>> {
  const supabase = await createClient();
  const { data: lp } = await supabase
    .from("qc_lps")
    .select("id, qc_fund_id")
    .eq("id", lpId)
    .maybeSingle();
  if (!lp) return { ok: false, error: "LP not found." };
  const gate = await vehicleWriteGate(lp.qc_fund_id);
  if (gate.error) return { ok: false, error: gate.error };
  const svc = createServiceClient();
  const { error } = await svc.from("qc_lps").delete().eq("id", lpId);
  if (error) return { ok: false, error: error.message };
  revalidateVista();
  return { ok: true, data: null };
}

// ---- Cash flows ---------------------------------------------------------------

export interface FlowImportRow {
  lpName: string;
  kind: "call" | "distribution" | "recallable_distribution";
  amountUsd: number;
  flowDate: string; // ISO
  callNumber?: number | null;
  memo?: string | null;
}

function flowFingerprint(row: {
  lpId: string;
  kind: string;
  amountUsd: number;
  flowDate: string;
  callNumber: number | null;
  memo: string | null;
}): string {
  return createHash("sha256")
    .update(
      [
        row.lpId,
        row.kind,
        row.amountUsd.toFixed(2),
        row.flowDate,
        row.callNumber ?? "",
        norm(row.memo ?? ""),
      ].join("|"),
    )
    .digest("hex");
}

export interface FlowImportReport {
  inserted: number;
  duplicates: number;
  unmatchedLpNames: string[];
}

// Bulk import (paste-grid / CSV). Deterministic LP matching by normalized
// name — an unmatched name SKIPS the row and reports it, never guesses.
// content_fingerprint makes re-importing the same rows a no-op.
export async function importFlows(
  qcFundId: string,
  rows: FlowImportRow[],
): Promise<ActionResult<FlowImportReport>> {
  const gate = await vehicleWriteGate(qcFundId);
  if (gate.error) return { ok: false, error: gate.error };
  if (rows.length === 0) return { ok: false, error: "No rows to import." };
  if (rows.length > 5000)
    return { ok: false, error: "That is more than 5,000 rows. Import in batches." };

  const supabase = await createClient();
  const { data: lps } = await supabase.from("qc_lps").select("id, name").eq("qc_fund_id", qcFundId);
  const byName = new Map((lps ?? []).map((l) => [norm(l.name), l.id]));

  const unmatched = new Set<string>();
  const inserts: {
    lp_id: string;
    kind: FlowImportRow["kind"];
    amount_usd: number;
    flow_date: string;
    call_number: number | null;
    memo: string | null;
    source: "imported";
    content_fingerprint: string;
  }[] = [];
  for (const r of rows) {
    const lpId = byName.get(norm(r.lpName));
    if (!lpId) {
      unmatched.add(r.lpName);
      continue;
    }
    if (!Number.isFinite(r.amountUsd) || r.amountUsd <= 0) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.flowDate)) continue;
    inserts.push({
      lp_id: lpId,
      kind: r.kind,
      amount_usd: r.amountUsd,
      flow_date: r.flowDate,
      call_number: r.callNumber ?? null,
      memo: r.memo?.trim() || null,
      source: "imported",
      content_fingerprint: flowFingerprint({
        lpId,
        kind: r.kind,
        amountUsd: r.amountUsd,
        flowDate: r.flowDate,
        callNumber: r.callNumber ?? null,
        memo: r.memo ?? null,
      }),
    });
  }
  if (inserts.length === 0) {
    return {
      ok: true,
      data: { inserted: 0, duplicates: 0, unmatchedLpNames: [...unmatched] },
    };
  }

  const svc = createServiceClient();
  const lpIds = [...new Set(inserts.map((r) => r.lp_id))];
  const fingerprints = [...new Set(inserts.map((r) => r.content_fingerprint))];
  const { data: existing, error: existingError } = await svc
    .from("qc_lp_flows")
    .select("lp_id, content_fingerprint")
    .in("lp_id", lpIds)
    .in("content_fingerprint", fingerprints);
  if (existingError) return { ok: false, error: existingError.message };

  const existingKeys = new Set(
    (existing ?? [])
      .filter((r) => r.content_fingerprint)
      .map((r) => `${r.lp_id}:${r.content_fingerprint}`),
  );
  // Drop rows already in the DB AND collapse duplicates within this same batch (a
  // doubled CSV/paste line) — either would violate the (lp_id, content_fingerprint)
  // partial unique index and abort the whole multi-row insert.
  const seenInBatch = new Set<string>();
  const fresh = inserts.filter((r) => {
    const key = `${r.lp_id}:${r.content_fingerprint}`;
    if (existingKeys.has(key) || seenInBatch.has(key)) return false;
    seenInBatch.add(key);
    return true;
  });
  if (fresh.length === 0) {
    return {
      ok: true,
      data: { inserted: 0, duplicates: inserts.length, unmatchedLpNames: [...unmatched] },
    };
  }

  const { data: inserted, error } = await svc.from("qc_lp_flows").insert(fresh).select("id");
  if (error) return { ok: false, error: error.message };
  revalidateVista();
  return {
    ok: true,
    data: {
      inserted: inserted?.length ?? 0,
      duplicates: inserts.length - fresh.length,
      unmatchedLpNames: [...unmatched],
    },
  };
}

export async function addFlow(
  lpId: string,
  row: Omit<FlowImportRow, "lpName">,
): Promise<ActionResult<null>> {
  const supabase = await createClient();
  const { data: lp } = await supabase
    .from("qc_lps")
    .select("id, qc_fund_id")
    .eq("id", lpId)
    .maybeSingle();
  if (!lp) return { ok: false, error: "LP not found." };
  const gate = await vehicleWriteGate(lp.qc_fund_id);
  if (gate.error) return { ok: false, error: gate.error };
  if (!Number.isFinite(row.amountUsd) || row.amountUsd <= 0) {
    return { ok: false, error: "The amount needs to be a positive number." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.flowDate))
    return { ok: false, error: "The flow needs a date." };
  const svc = createServiceClient();
  const { error } = await svc.from("qc_lp_flows").insert({
    lp_id: lpId,
    kind: row.kind,
    amount_usd: row.amountUsd,
    flow_date: row.flowDate,
    call_number: row.callNumber ?? null,
    memo: row.memo?.trim() || null,
    source: "entered",
  });
  if (error) return { ok: false, error: error.message };
  revalidateVista();
  return { ok: true, data: null };
}

export async function deleteFlow(flowId: string): Promise<ActionResult<null>> {
  const supabase = await createClient();
  const { data: flow } = await supabase
    .from("qc_lp_flows")
    .select("id, lp_id, qc_lps ( qc_fund_id )")
    .eq("id", flowId)
    .maybeSingle();
  const qcFundId = (flow?.qc_lps as { qc_fund_id: string } | null)?.qc_fund_id;
  if (!flow || !qcFundId) return { ok: false, error: "Flow not found." };
  const gate = await vehicleWriteGate(qcFundId);
  if (gate.error) return { ok: false, error: gate.error };
  const svc = createServiceClient();
  const { error } = await svc.from("qc_lp_flows").delete().eq("id", flowId);
  if (error) return { ok: false, error: error.message };
  revalidateVista();
  return { ok: true, data: null };
}

// ---- Positions ---------------------------------------------------------------

export async function createPosition(
  qcFundId: string,
  input: { name: string; security?: string | null },
): Promise<ActionResult<string>> {
  const gate = await vehicleWriteGate(qcFundId);
  if (gate.error) return { ok: false, error: gate.error };
  if (!input.name.trim()) return { ok: false, error: "The position needs a company name." };
  const svc = createServiceClient();
  const { data, error } = await svc
    .from("qc_positions")
    .insert({
      qc_fund_id: qcFundId,
      name: input.name.trim(),
      security: input.security?.trim() || null,
    })
    .select("id")
    .single();
  if (error || !data)
    return { ok: false, error: error?.message ?? "Could not create the position." };
  revalidateVista();
  return { ok: true, data: data.id };
}

// Mirror of Pulse's promoteToPortfolio: a funded Clarity deal becomes a Vista
// position without re-entering the company. Idempotent (returns the existing
// position), scoped to the active vehicle, and gated to non-viewers. Reads go
// through the authenticated client (RLS); the qc_positions write goes through
// the service role. Direct insert, not createPosition, so it can carry the
// company_profile_id / pulse_company_id identity.
export async function promoteToQuarterClose(profileId: string): Promise<ActionResult<string>> {
  const authClient = await createClient();
  const { data: profile } = await authClient
    .from("company_profiles")
    .select("id, user_id, fund_id, company_name, status")
    .eq("id", profileId)
    .maybeSingle();
  if (!profile) return { ok: false, error: "Deal not found." };

  const vehicle = await getVehicle();
  if (!vehicle) {
    return { ok: false, error: "Set up your fund in Vista first, then add this deal." };
  }

  const gate = await vehicleWriteGate(vehicle.id);
  if (gate.error !== null) return { ok: false, error: gate.error };

  // Scope discipline, same rule as linkPositionToPulse: a pack may only cite a
  // deal from the SAME scope as the vehicle. The profile above is read under RLS,
  // which admits the caller's personal deals and every fund they belong to, so
  // without this check a partner could promote a personal or other-fund deal into
  // this fund's positions, where tear sheets and the LP letter would then cite it.
  const sameScope = gate.fundId ? profile.fund_id === gate.fundId : profile.fund_id === null;
  if (!sameScope) {
    return { ok: false, error: "That deal belongs to a different workspace." };
  }

  const svc = createServiceClient();
  const { data: existing } = await svc
    .from("qc_positions")
    .select("id")
    .eq("qc_fund_id", vehicle.id)
    .eq("company_profile_id", profileId)
    .maybeSingle();
  if (existing) return { ok: true, data: existing.id };

  const { data: pulseLink } = await svc
    .from("pulse_companies")
    .select("id")
    .eq("company_profile_id", profileId)
    .maybeSingle();
  const pulseCompanyId = pulseLink?.id ?? null;

  const { data: position, error: insErr } = await svc
    .from("qc_positions")
    .insert({
      qc_fund_id: vehicle.id,
      name: profile.company_name ?? "Unnamed company",
      company_profile_id: profileId,
      pulse_company_id: pulseCompanyId,
    })
    .select("id")
    .single();
  if (insErr?.code === "23505") {
    // Raced another promotion (or the pulse-company unique index): the winner's
    // row is the answer.
    const { data: raced } = await svc
      .from("qc_positions")
      .select("id")
      .eq("qc_fund_id", vehicle.id)
      .eq("company_profile_id", profileId)
      .maybeSingle();
    if (raced) return { ok: true, data: raced.id };
  }
  if (insErr || !position) return { ok: false, error: "Could not add this deal to the fund." };

  revalidateVista();
  revalidatePath(`/clarity/${profileId}`);
  return { ok: true, data: position.id };
}

export async function addPositionEvent(
  positionId: string,
  ev: {
    kind: "investment" | "follow_on" | "proceeds" | "write_off";
    amountUsd: number;
    costRelievedUsd?: number | null;
    eventDate: string;
    memo?: string | null;
  },
): Promise<ActionResult<null>> {
  const supabase = await createClient();
  const { data: position } = await supabase
    .from("qc_positions")
    .select("id, qc_fund_id")
    .eq("id", positionId)
    .maybeSingle();
  if (!position) return { ok: false, error: "Position not found." };
  const gate = await vehicleWriteGate(position.qc_fund_id);
  if (gate.error) return { ok: false, error: gate.error };
  if (!Number.isFinite(ev.amountUsd) || ev.amountUsd < 0) {
    return { ok: false, error: "The amount needs to be a number." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ev.eventDate))
    return { ok: false, error: "The event needs a date." };
  if (ev.kind === "proceeds" && (ev.costRelievedUsd == null || ev.costRelievedUsd < 0)) {
    return {
      ok: false,
      error: "Proceeds need the cost relieved (the basis sold), so realized gains stay data.",
    };
  }
  const user = await currentUser();
  const svc = createServiceClient();
  const { error } = await svc.from("qc_position_events").insert({
    position_id: positionId,
    kind: ev.kind,
    amount_usd: ev.amountUsd,
    cost_relieved_usd: ev.kind === "proceeds" ? (ev.costRelievedUsd ?? null) : null,
    event_date: ev.eventDate,
    memo: ev.memo?.trim() || null,
    created_by: user?.id ?? null,
  });
  if (error) return { ok: false, error: error.message };

  // Status follows the ledger: write_off parks the position; proceeds that
  // relieve the full basis mark it exited. Partner can re-edit via events.
  if (ev.kind === "write_off") {
    await svc.from("qc_positions").update({ status: "written_off" }).eq("id", positionId);
  } else if (ev.kind === "proceeds") {
    // Recompute basis vs cost relieved from all events: a sale that relieves
    // the full cost basis exits the position, so it no longer demands a mark.
    const { data: events } = await svc
      .from("qc_position_events")
      .select("kind, amount_usd, cost_relieved_usd")
      .eq("position_id", positionId);
    let invested = 0;
    let relieved = 0;
    for (const e of events ?? []) {
      if (e.kind === "investment" || e.kind === "follow_on") invested += Number(e.amount_usd) || 0;
      if (e.kind === "proceeds") relieved += Number(e.cost_relieved_usd) || 0;
    }
    // Cent-level tolerance so float dust never leaves a fully realized position
    // stuck 'active'. The .eq("status","active") guard means this only ever
    // promotes active -> exited; a written_off position (or one already exited)
    // is never silently downgraded by a later proceeds/recovery event.
    if (invested > 0 && relieved >= invested - 0.005) {
      await svc
        .from("qc_positions")
        .update({ status: "exited" })
        .eq("id", positionId)
        .eq("status", "active");
    }
  }
  revalidateVista();
  return { ok: true, data: null };
}

// The deal-identity seam: a MANUAL picker, never a classifier. Passing null
// unlinks. The unique partial index refuses double-linking a pulse company.
export async function linkPositionToPulse(
  positionId: string,
  pulseCompanyId: string | null,
): Promise<ActionResult<null>> {
  const supabase = await createClient();
  const { data: position } = await supabase
    .from("qc_positions")
    .select("id, qc_fund_id")
    .eq("id", positionId)
    .maybeSingle();
  if (!position) return { ok: false, error: "Position not found." };
  const gate = await vehicleWriteGate(position.qc_fund_id);
  if (gate.error !== null) return { ok: false, error: gate.error };

  let companyProfileId: string | null = null;
  if (pulseCompanyId) {
    // Visibility check through the authenticated client: the partner must be
    // able to SEE the pulse company they are linking.
    const { data: company } = await supabase
      .from("pulse_companies")
      .select("id, company_profile_id, fund_id")
      .eq("id", pulseCompanyId)
      .maybeSingle();
    if (!company) return { ok: false, error: "That Pulse company is not in this workspace." };
    // Scope discipline: a pack may only cite a Pulse company from the SAME
    // scope as the vehicle. A fund vehicle links a fund company in that fund; a
    // personal vehicle links a personal company. Linking across scopes would
    // leak another workspace's data into an LP-facing pack.
    const sameScope = gate.fundId ? company.fund_id === gate.fundId : company.fund_id === null;
    if (!sameScope) {
      return { ok: false, error: "That Pulse company belongs to a different workspace." };
    }
    companyProfileId = company.company_profile_id;
  }
  const svc = createServiceClient();
  const { error } = await svc
    .from("qc_positions")
    .update({ pulse_company_id: pulseCompanyId, company_profile_id: companyProfileId })
    .eq("id", positionId);
  if (error) {
    if (error.code === "23505")
      return { ok: false, error: "That Pulse company is already linked to another position." };
    return { ok: false, error: error.message };
  }
  revalidateVista();
  return { ok: true, data: null };
}

// ---- Fund documents ---------------------------------------------------------------

const sanitizeFilename = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, "_");
const MAX_DOC_BYTES = 40 * 1024 * 1024;

export interface UploadedDocReport {
  uploaded: number;
  alreadyOnFile: number;
}

// Upload LPA / side letters / admin statement / prior letters. Side letters
// are partner-attributed to an LP HERE (deterministic, never a classifier).
// content_fingerprint is the byte hash: re-uploading the same file is a
// friendly no-op. Parsing advances on the quarter cron.
export async function uploadFundDocuments(
  qcFundId: string,
  kind: "lpa" | "side_letter" | "admin_statement" | "prior_letter",
  formData: FormData,
  opts: { lpId?: string | null; periodEnd?: string | null } = {},
): Promise<ActionResult<UploadedDocReport>> {
  const gate = await vehicleWriteGate(qcFundId);
  if (gate.error) return { ok: false, error: gate.error };
  if (kind === "side_letter" && !opts.lpId) {
    return { ok: false, error: "Pick which LP this side letter belongs to." };
  }
  if (
    kind === "admin_statement" &&
    !(opts.periodEnd && /^\d{4}-\d{2}-\d{2}$/.test(opts.periodEnd))
  ) {
    return { ok: false, error: "The statement needs its period end." };
  }
  const user = await currentUser();
  const files = formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { ok: false, error: "Add at least one file." };
  for (const f of files) {
    if (f.size > MAX_DOC_BYTES) return { ok: false, error: `${f.name} is too large (40MB max).` };
  }

  const svc = createServiceClient();
  let uploaded = 0;
  let alreadyOnFile = 0;
  for (const f of files) {
    const bytes = Buffer.from(await f.arrayBuffer());
    const fingerprint = createHash("sha256").update(bytes).digest("hex");
    const path = `${qcFundId}/${kind}/${crypto.randomUUID()}-${sanitizeFilename(f.name)}`;
    const { error: insErr } = await svc.from("qc_documents").insert({
      qc_fund_id: qcFundId,
      kind,
      lp_id: kind === "side_letter" ? (opts.lpId ?? null) : null,
      period_end: opts.periodEnd ?? null,
      filename: f.name,
      content_type: f.type || null,
      content_length: f.size,
      storage_path: path,
      content_fingerprint: fingerprint,
      parse_status: "queued",
      uploaded_by: user?.id ?? null,
    });
    if (insErr?.code === "23505") {
      alreadyOnFile++;
      continue;
    }
    if (insErr) return { ok: false, error: insErr.message };
    const up = await svc.storage
      .from("quarter-docs")
      .upload(path, bytes, { contentType: f.type || "application/octet-stream", upsert: true });
    if (up.error) {
      // Keep the row honest: a failed upload must not sit 'queued' forever.
      await svc
        .from("qc_documents")
        .update({ parse_status: "failed", error: `upload failed: ${up.error.message}` })
        .eq("qc_fund_id", qcFundId)
        .eq("content_fingerprint", fingerprint);
      return { ok: false, error: `Could not store ${f.name}. Try again.` };
    }
    uploaded++;
  }
  revalidateVista();
  return { ok: true, data: { uploaded, alreadyOnFile } };
}

// ---- Marks ---------------------------------------------------------------

// Partner-entered, never proposed. Re-entering a (position, period) appends a
// superseding row — the restatement chain stays legible forever.
export async function enterMark(
  positionId: string,
  input: {
    periodEnd: string;
    valueUsd: number;
    basis?: string | null;
    note?: string | null;
    carriedForward?: boolean;
  },
): Promise<ActionResult<null>> {
  const user = await currentUser();
  if (!user) return { ok: false, error: "Not signed in." };
  const supabase = await createClient();
  const { data: position } = await supabase
    .from("qc_positions")
    .select("id, qc_fund_id")
    .eq("id", positionId)
    .maybeSingle();
  if (!position) return { ok: false, error: "Position not found." };
  const gate = await vehicleWriteGate(position.qc_fund_id);
  if (gate.error) return { ok: false, error: gate.error };
  if (!Number.isFinite(input.valueUsd) || input.valueUsd < 0) {
    return { ok: false, error: "The mark needs to be zero or a positive number." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.periodEnd))
    return { ok: false, error: "The mark needs a quarter end." };

  const svc = createServiceClient();
  const { data: live } = await svc
    .from("qc_marks")
    .select("id")
    .eq("position_id", positionId)
    .eq("period_end", input.periodEnd)
    .eq("superseded", false)
    .maybeSingle();
  if (live) {
    const { error: supErr } = await svc
      .from("qc_marks")
      .update({ superseded: true })
      .eq("id", live.id);
    if (supErr) return { ok: false, error: supErr.message };
  }
  const { error } = await svc.from("qc_marks").insert({
    position_id: positionId,
    period_end: input.periodEnd,
    value_usd: input.valueUsd,
    basis: input.basis?.trim() || null,
    note: input.note?.trim() || null,
    carried_forward: input.carriedForward ?? false,
    entered_by: user.id,
    supersedes_mark_id: live?.id ?? null,
  });
  if (error) {
    // Two marks for the same (position, period) racing: the live-mark partial
    // unique index rejects the loser. Ask for a refresh rather than surfacing
    // the raw constraint error.
    if (error.code === "23505") {
      return { ok: false, error: "This mark was just updated elsewhere. Refresh and try again." };
    }
    return { ok: false, error: error.message };
  }
  revalidateVista();
  return { ok: true, data: null };
}
