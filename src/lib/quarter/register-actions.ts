"use server";

// Server actions for the Fund Terms Register and the quarterly Assemble:
// confirm / edit-and-confirm / reject register entries (the partner decision
// is THE write — nothing auto-confirms), and the assemble kick with its
// pre-flight gate. Reads via the authenticated client; writes service-role
// behind the vehicle gate (the quarter/actions.ts doctrine).

import { renderMarkdownToDocx } from "@/lib/clarity/docgen/render";
import type { ActionResult } from "@/lib/inbound/deal-actions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { TERM_DEFS, type TermKey } from "./lpa-norms";
import { type AssembleBlocker, assembleBlockers, runQuarterRun } from "./orchestrate";
import { getPack } from "./queries";
import { assemblePackMarkdown } from "./render";
import { revalidateVista } from "./revalidate";
import type { FundMathOutput } from "./types";

async function currentUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

// Server Actions resolve by action ID, not by URL, so the proxy's email gate
// never runs for them. Every write gate below re-checks the claim itself.
async function unverifiedError(): Promise<string | null> {
  const user = await currentUser();
  if (!user) return "Not signed in.";
  if (user.app_metadata?.email_otp_verified !== true) {
    return "Verify your email address to continue.";
  }
  return null;
}

// Visibility (RLS) + non-viewer write gate on the term's vehicle.
async function termWriteGate(termId: string): Promise<
  | { error: string }
  | {
      error: null;
      term: {
        id: string;
        qc_fund_id: string;
        term_key: string;
        status: string;
        fund_id: string | null;
      };
    }
> {
  const denied = await unverifiedError();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { data: term } = await supabase
    .from("qc_terms")
    .select("id, qc_fund_id, term_key, status, qc_funds!inner ( fund_id )")
    .eq("id", termId)
    .maybeSingle();
  if (!term) return { error: "Register entry not found." };
  const fundId = (term.qc_funds as unknown as { fund_id: string | null }).fund_id;
  if (fundId) {
    const user = await currentUser();
    if (!user) return { error: "Not signed in." };
    const { data: member } = await supabase
      .from("fund_members")
      .select("role")
      .eq("fund_id", fundId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!member || member.role === "viewer") {
      return { error: "Only fund members can confirm register terms. Viewers are read-only." };
    }
  }
  return {
    error: null,
    term: {
      id: term.id,
      qc_fund_id: term.qc_fund_id,
      term_key: term.term_key,
      status: term.status,
      fund_id: fundId,
    },
  };
}

// Denormalize dates the math needs onto the vehicle at confirmation time.
async function denormalizeOnConfirm(
  qcFundId: string,
  termKey: string,
  normalized: unknown,
): Promise<void> {
  if (termKey !== "investment_period") return;
  const svc = createServiceClient();
  const { data: vehicle } = await svc
    .from("qc_funds")
    .select("first_close_date, investment_period_end")
    .eq("id", qcFundId)
    .maybeSingle();
  if (!vehicle || vehicle.investment_period_end) return;
  const years = (normalized as { years?: number } | null)?.years;
  if (!years || !vehicle.first_close_date) return;
  const d = new Date(`${vehicle.first_close_date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + Math.round(years * 12));
  await svc
    .from("qc_funds")
    .update({ investment_period_end: d.toISOString().slice(0, 10) })
    .eq("id", qcFundId);
}

export async function confirmTerm(termId: string): Promise<ActionResult<null>> {
  const gate = await termWriteGate(termId);
  if (gate.error !== null) return { ok: false, error: gate.error };
  const user = await currentUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const svc = createServiceClient();
  const { data: term } = await svc.from("qc_terms").select("normalized").eq("id", termId).single();
  const { data: updated, error } = await svc
    .from("qc_terms")
    .update({
      status: "confirmed",
      needs_review: false,
      confirmed_by: user.id,
      confirmed_at: new Date().toISOString(),
    })
    .eq("id", termId)
    .eq("status", "proposed")
    .select("id");
  if (error) return { ok: false, error: error.message };
  // The status guard matched no row: the term was already decided. Report it
  // instead of claiming success and denormalizing off a stale read.
  if (!updated?.length) {
    return { ok: false, error: "This term was already decided. Refresh to see its current state." };
  }
  await denormalizeOnConfirm(gate.term.qc_fund_id, gate.term.term_key, term?.normalized ?? null);
  revalidateVista();
  return { ok: true, data: null };
}

/** The partner corrects the reading, then confirms: the edited value is
 *  normalized + assessed deterministically; evidence is cleared (the value is
 *  now the PARTNER'S, attributed, not a model quote). */
export async function editAndConfirmTerm(
  termId: string,
  rawValue: unknown,
): Promise<ActionResult<null>> {
  const gate = await termWriteGate(termId);
  if (gate.error !== null) return { ok: false, error: gate.error };
  const user = await currentUser();
  if (!user) return { ok: false, error: "Not signed in." };

  const key = gate.term.term_key as TermKey;
  const def = TERM_DEFS[key];
  const normalized = def.normalize(rawValue);
  if (normalized === null) {
    return { ok: false, error: "That value did not read as a valid setting for this term." };
  }
  // biome-ignore lint/suspicious/noExplicitAny: keyed dispatch pinned by the norms gate
  const assessment = def.assess(normalized as any);

  const svc = createServiceClient();
  const { data: updated, error } = await svc
    .from("qc_terms")
    .update({
      cell: {
        value: rawValue,
        // Partner-entered, not document-extracted: the cell status reflects an
        // inferred (attributed) value, never a grounded "found" quote.
        status: "inferred",
        confidence: 1,
        evidence: null,
        sourceRef: "entered by partner",
      } as never,
      normalized: normalized as never,
      severity: assessment.severity,
      status: "confirmed",
      needs_review: false,
      review_reason: null,
      confirmed_by: user.id,
      confirmed_at: new Date().toISOString(),
    })
    .eq("id", termId)
    .eq("status", "proposed")
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!updated?.length) {
    return { ok: false, error: "This term was already decided. Refresh to see its current state." };
  }
  await denormalizeOnConfirm(gate.term.qc_fund_id, key, normalized);
  revalidateVista();
  return { ok: true, data: null };
}

export async function rejectTerm(termId: string): Promise<ActionResult<null>> {
  const gate = await termWriteGate(termId);
  if (gate.error !== null) return { ok: false, error: gate.error };
  const svc = createServiceClient();
  const { data: updated, error } = await svc
    .from("qc_terms")
    .update({ status: "rejected", needs_review: false })
    .eq("id", termId)
    .eq("status", "proposed")
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!updated?.length) {
    return { ok: false, error: "This term was already decided. Refresh to see its current state." };
  }
  revalidateVista();
  return { ok: true, data: null };
}

/** Confirm a term as ABSENT: the partner attests the document does not
 *  address it, which clears the math gate for optional terms. */
export async function confirmTermAbsent(termId: string): Promise<ActionResult<null>> {
  const gate = await termWriteGate(termId);
  if (gate.error !== null) return { ok: false, error: gate.error };
  const user = await currentUser();
  if (!user) return { ok: false, error: "Not signed in." };
  const svc = createServiceClient();
  const { data: updated, error } = await svc
    .from("qc_terms")
    .update({
      cell: {
        value: null,
        status: "missing",
        confidence: 1,
        evidence: null,
        sourceRef: "confirmed absent by partner",
      } as never,
      normalized: null,
      status: "confirmed",
      needs_review: false,
      review_reason: null,
      confirmed_by: user.id,
      confirmed_at: new Date().toISOString(),
    })
    .eq("id", termId)
    .eq("status", "proposed")
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!updated?.length) {
    return { ok: false, error: "This term was already decided. Refresh to see its current state." };
  }
  revalidateVista();
  return { ok: true, data: null };
}

// ---- Assemble ---------------------------------------------------------------

// The action-side kick (UX): checks the gate, enqueues the run, fires the
// worker. The orchestrator's gate step re-checks at claim time (the boundary).
export async function assembleQuarter(
  qcFundId: string,
  periodEnd: string,
): Promise<ActionResult<{ runId: string | null; blockers: AssembleBlocker[] }>> {
  const denied = await unverifiedError();
  if (denied) return { ok: false, error: denied };
  const supabase = await createClient();
  const { data: vehicle } = await supabase
    .from("qc_funds")
    .select("id, fund_id")
    .eq("id", qcFundId)
    .maybeSingle();
  if (!vehicle) return { ok: false, error: "Fund not found." };
  if (vehicle.fund_id) {
    const user = await currentUser();
    const { data: member } = user
      ? await supabase
          .from("fund_members")
          .select("role")
          .eq("fund_id", vehicle.fund_id)
          .eq("user_id", user.id)
          .maybeSingle()
      : { data: null };
    if (!member || member.role === "viewer") {
      return {
        ok: false,
        error: "Only fund members can assemble the quarter. Viewers are read-only.",
      };
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(periodEnd))
    return { ok: false, error: "The quarter needs its end date." };

  const svc = createServiceClient();
  const blockers = await assembleBlockers(svc, qcFundId, periodEnd);
  if (blockers.length > 0) return { ok: true, data: { runId: null, blockers } };

  const user = await currentUser();
  const { data: run, error } = await svc
    .from("qc_runs")
    .insert({
      qc_fund_id: qcFundId,
      kind: "assemble",
      period_end: periodEnd,
      status: "queued",
      created_by: user?.id ?? null,
    })
    .select("id")
    .maybeSingle();
  if (error && error.code !== "23505") return { ok: false, error: error.message };
  // 23505: an active run for this (fund, period) already exists. Recover the
  // most recent run regardless of status — between the failed insert and this
  // read the conflicting run may have advanced past queued/running, and
  // kicking a settled run is a safe no-op.
  const runId =
    run?.id ??
    (
      await svc
        .from("qc_runs")
        .select("id")
        .eq("qc_fund_id", qcFundId)
        .eq("kind", "assemble")
        .eq("period_end", periodEnd)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle()
    ).data?.id ??
    null;

  if (runId) await kickQuarterWork(runId);
  revalidateVista();
  return { ok: true, data: { runId, blockers: [] } };
}

/** Manual "Retry now" for a failed assemble: re-kick the latest run (the
 *  orchestrator re-claims status in (queued,failed) while attempts remain), or
 *  start a fresh assembly when none exists. Same write gate as assembleQuarter. */
export async function retryAssemble(
  qcFundId: string,
  periodEnd: string,
): Promise<ActionResult<null>> {
  const denied = await unverifiedError();
  if (denied) return { ok: false, error: denied };
  const supabase = await createClient();
  const { data: vehicle } = await supabase
    .from("qc_funds")
    .select("id, fund_id")
    .eq("id", qcFundId)
    .maybeSingle();
  if (!vehicle) return { ok: false, error: "Fund not found." };
  if (vehicle.fund_id) {
    const user = await currentUser();
    const { data: member } = user
      ? await supabase
          .from("fund_members")
          .select("role")
          .eq("fund_id", vehicle.fund_id)
          .eq("user_id", user.id)
          .maybeSingle()
      : { data: null };
    if (!member || member.role === "viewer") {
      return {
        ok: false,
        error: "Only fund members can assemble the quarter. Viewers are read-only.",
      };
    }
  }

  const svc = createServiceClient();
  const { data: run } = await svc
    .from("qc_runs")
    .select("id")
    .eq("qc_fund_id", qcFundId)
    .eq("kind", "assemble")
    .eq("period_end", periodEnd)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!run) {
    const result = await assembleQuarter(qcFundId, periodEnd);
    return result.ok ? { ok: true, data: null } : result;
  }
  await kickQuarterWork(run.id);
  revalidateVista();
  return { ok: true, data: null };
}

/** Pre-flight readout for the UI (named blockers, plain English). */
export async function getAssembleBlockers(
  qcFundId: string,
  periodEnd: string,
): Promise<ActionResult<AssembleBlocker[]>> {
  const denied = await unverifiedError();
  if (denied) return { ok: false, error: denied };
  const supabase = await createClient();
  const { data: vehicle } = await supabase
    .from("qc_funds")
    .select("id")
    .eq("id", qcFundId)
    .maybeSingle();
  if (!vehicle) return { ok: false, error: "Fund not found." };
  const svc = createServiceClient();
  return { ok: true, data: await assembleBlockers(svc, qcFundId, periodEnd) };
}

// Self-POST kick with an in-process fallback (the kickPulseWork doctrine):
// the minutely cron is the guarantee either way.
async function kickQuarterWork(runId: string): Promise<void> {
  const base = process.env.NEXT_PUBLIC_SITE_URL;
  const secret = process.env.CRON_SECRET;
  if (base && secret) {
    try {
      await fetch(`${base}/api/cron/quarter`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
        body: JSON.stringify({ runId }),
      });
      return;
    } catch (e) {
      console.error("[quarter] kick failed, falling back in-process:", e);
    }
  }
  const { after } = await import("next/server");
  after(() =>
    runQuarterRun(runId).catch((e) => console.error("[quarter] in-process run failed:", e)),
  );
}

// ---- Letter editing, discrepancy resolution, export -------------------------

// Resolve the run -> vehicle for the gate (the tie-out actions key off runId).
async function runWriteGate(
  runId: string,
): Promise<{ error: string } | { error: null; qcFundId: string; periodEnd: string | null }> {
  const denied = await unverifiedError();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { data: run } = await supabase
    .from("qc_runs")
    .select("id, qc_fund_id, period_end, qc_funds!inner ( fund_id )")
    .eq("id", runId)
    .maybeSingle();
  if (!run) return { error: "Run not found." };
  const fundId = (run.qc_funds as unknown as { fund_id: string | null }).fund_id;
  if (fundId) {
    const user = await currentUser();
    if (!user) return { error: "Not signed in." };
    const { data: member } = await supabase
      .from("fund_members")
      .select("role")
      .eq("fund_id", fundId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!member || member.role === "viewer") {
      return { error: "Only fund members can edit the pack. Viewers are read-only." };
    }
  }
  return { error: null, qcFundId: run.qc_fund_id, periodEnd: run.period_end };
}

export async function saveLetterEdit(runId: string, markdown: string): Promise<ActionResult<null>> {
  const gate = await runWriteGate(runId);
  if (gate.error !== null) return { ok: false, error: gate.error };
  if (markdown.includes("—")) {
    return { ok: false, error: "Please remove the long dash before saving." };
  }
  const svc = createServiceClient();
  const { error } = await svc
    .from("qc_letters")
    .update({ edited_markdown: markdown, status: "edited" })
    .eq("run_id", runId);
  if (error) return { ok: false, error: error.message };
  revalidateVista();
  return { ok: true, data: null };
}

export async function resolveDiscrepancy(
  discrepancyId: string,
  resolution: "acknowledged" | "resolved",
  note: string,
): Promise<ActionResult<null>> {
  const supabase = await createClient();
  const { data: disc } = await supabase
    .from("qc_discrepancies")
    .select("id, run_id")
    .eq("id", discrepancyId)
    .maybeSingle();
  if (!disc) return { ok: false, error: "Item not found." };
  const gate = await runWriteGate(disc.run_id);
  if (gate.error !== null) return { ok: false, error: gate.error };
  const user = await currentUser();
  const svc = createServiceClient();
  const { error } = await svc
    .from("qc_discrepancies")
    .update({
      status: resolution,
      resolution_note: note.trim() || null,
      resolved_by: user?.id ?? null,
      resolved_at: new Date().toISOString(),
    })
    .eq("id", discrepancyId);
  if (error) return { ok: false, error: error.message };
  revalidateVista();
  return { ok: true, data: null };
}

// Render the pack (letter + performance + capital accounts + tear sheets) to a
// .docx, store it in the private quarter-docs bucket, and return a signed
// download URL. Marks the letter exported. VCOS never emails LPs.
export async function exportPack(runId: string): Promise<ActionResult<string>> {
  const gate = await runWriteGate(runId);
  if (gate.error !== null) return { ok: false, error: gate.error };
  if (!gate.periodEnd) return { ok: false, error: "This run has no quarter." };

  const pack = await getPack(gate.qcFundId, gate.periodEnd);
  if (!pack || pack.runId !== runId) return { ok: false, error: "The pack is not ready yet." };
  if (!pack.letter) return { ok: false, error: "The letter is not drafted yet." };

  const [y, m] = gate.periodEnd.split("-").map(Number);
  const periodLabel = `Q${Math.ceil(m / 3)} ${y}`;
  const markdown = assemblePackMarkdown({
    fundName: pack.fundName,
    periodLabel,
    math: {
      fund: pack.performance,
      perLp: pack.perLp,
      audit: pack.audit,
    } as unknown as FundMathOutput,
    tearSheets: pack.tearSheets.map((t) => t.markdown),
    letterMarkdown: pack.letter.edited ?? pack.letter.markdown,
    openDiscrepancies: pack.discrepancies
      .filter((d) => d.status === "open")
      .map((d) => ({ detail: d.detail })),
  });

  let bytes: Buffer;
  try {
    bytes = await renderMarkdownToDocx(markdown);
  } catch (e) {
    return {
      ok: false,
      error: `Could not build the document: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  const svc = createServiceClient();
  const path = `${gate.qcFundId}/packs/${runId}.docx`;
  const { error: upErr } = await svc.storage.from("quarter-docs").upload(path, bytes, {
    contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    upsert: true,
  });
  if (upErr) return { ok: false, error: upErr.message };

  const filename = `${pack.fundName.replace(/[^a-zA-Z0-9]+/g, "-")}-${periodLabel.replace(" ", "-")}-LP-pack.docx`;
  const { data: signed, error: sErr } = await svc.storage
    .from("quarter-docs")
    .createSignedUrl(path, 300, { download: filename });
  if (sErr || !signed) return { ok: false, error: "Could not create a download link." };

  // Mark exported only once the document is stored AND a download link is in
  // hand: a failure before here must not leave the letter falsely 'exported'.
  await svc
    .from("qc_letters")
    .update({ status: "exported", exported_at: new Date().toISOString() })
    .eq("run_id", runId);

  revalidateVista();
  return { ok: true, data: signed.signedUrl };
}
