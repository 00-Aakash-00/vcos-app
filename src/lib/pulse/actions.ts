"use server";

// Server actions for Pulse routing and the portfolio roster: promotion from a
// Clarity investment, direct company creation, cross-mailbox re-filing, and
// unassigned-update attribution. Reads go through the authenticated client
// (RLS is the visibility gate); pulse_* writes go through the service role
// (clients have no write policy there). Permission-sensitive steps run their
// gate through the AUTHENTICATED client first (a 0-row update = no permission,
// the assignDeal doctrine).

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireVerified } from "@/lib/auth/queries";
import { detectStrategy } from "@/lib/clarity/documents/doc-types";
import { getActiveContext } from "@/lib/funds/context";
import { extractCompanyProfile } from "@/lib/inbound/actions";
import type { ActionResult } from "@/lib/inbound/deal-actions";
import type { ChainHop } from "@/lib/inbound/forwarding";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { fileFingerprint, ingestPulseUpdate, updateFingerprint } from "./intake";
import { kickPulseWork } from "./orchestrate";
import { advancePulseParses } from "./parse";
import { founderEmailsFromChain } from "./route";

const asEmails = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((e): e is string => typeof e === "string") : [];

// Writes to fund-scoped rows require a non-viewer membership (RLS only gates
// VISIBILITY; these actions write via the service role). Personal-scope rows
// are owner-only by RLS visibility already. Returns an error message or null.
async function writeAccessError(fundId: string | null): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Not signed in.";
  // Server Actions resolve by action ID, not by URL, so the proxy's email gate
  // never runs for them. Checked above the personal-scope exit so personal
  // writes are covered too.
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

// ---- Promotion: Clarity investment -> Pulse company --------------------------

// One-way and terminal: the profile leaves Flow scoring and deal routing
// (status 'in_portfolio'); re-promotion is a no-op returning the existing
// company. The permission gate IS the authenticated status update — RLS
// (owner or fund member >= member) decides, never this code.
export async function promoteToPortfolio(profileId: string): Promise<ActionResult<string>> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("company_profiles")
    .select("id, user_id, fund_id, company_name, domain, forwarding_chain, status")
    .eq("id", profileId)
    .maybeSingle();
  if (!profile) return { ok: false, error: "Deal not found." };

  const svc = createServiceClient();
  const { data: existing } = await svc
    .from("pulse_companies")
    .select("id")
    .eq("company_profile_id", profileId)
    .maybeSingle();
  if (existing) return { ok: true, data: existing.id };

  // Permission gate: only someone who may edit the profile may promote it.
  const { data: gated, error: gateErr } = await supabase
    .from("company_profiles")
    .update({ status: "in_portfolio" })
    .eq("id", profileId)
    .select("id");
  if (gateErr?.code === "42501" || (!gateErr && (gated?.length ?? 0) === 0)) {
    return { ok: false, error: "Only fund members can promote a deal. Viewers are read-only." };
  }
  if (gateErr) return { ok: false, error: "Could not promote this deal." };

  const chain = Array.isArray(profile.forwarding_chain)
    ? (profile.forwarding_chain as unknown as ChainHop[])
    : [];
  const { data: company, error: insErr } = await svc
    .from("pulse_companies")
    .insert({
      user_id: profile.user_id,
      fund_id: profile.fund_id,
      company_profile_id: profileId,
      name: profile.company_name ?? "Unnamed company",
      domain: profile.domain,
      founder_emails: founderEmailsFromChain(chain) as unknown as Json,
      status: "active",
    })
    .select("id")
    .single();
  if (insErr?.code === "23505") {
    // Raced another promotion; the winner's row is the answer.
    const { data: raced } = await svc
      .from("pulse_companies")
      .select("id")
      .eq("company_profile_id", profileId)
      .maybeSingle();
    if (raced) return { ok: true, data: raced.id };
  }
  if (insErr || !company) {
    // Roll the gate back so the deal is not stranded out of Flow.
    await svc.from("company_profiles").update({ status: profile.status }).eq("id", profileId);
    return { ok: false, error: "Could not create the Pulse record." };
  }

  revalidatePath("/pulse");
  revalidatePath("/");
  // The deal just moved out of Flow and into Clarity's portfolio tab; that list
  // has to be invalidated too or the partner is told nothing happened.
  revalidatePath("/clarity");
  return { ok: true, data: company.id };
}

// ---- Direct creation ----------------------------------------------------------

export interface NewPulseCompany {
  name: string;
  domain?: string | null;
  founderEmails?: string[];
}

export async function addPulseCompany(input: NewPulseCompany): Promise<ActionResult<string>> {
  const name = input.name?.trim();
  if (!name) return { ok: false, error: "Give the company a name." };

  const { context } = await getActiveContext();
  if (context.kind === "fund" && context.role === "viewer") {
    return { ok: false, error: "Only fund members can add companies. Viewers are read-only." };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  const founderEmails = [
    ...new Set((input.founderEmails ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean)),
  ];
  const svc = createServiceClient();
  const { data: company, error } = await svc
    .from("pulse_companies")
    .insert({
      user_id: context.kind === "personal" ? user.id : null,
      fund_id: context.kind === "fund" ? context.fund.id : null,
      name,
      domain:
        input.domain
          ?.trim()
          .toLowerCase()
          .replace(/^www\./, "") || null,
      founder_emails: founderEmails as unknown as Json,
      status: "active",
    })
    .select("id")
    .single();
  if (error || !company) return { ok: false, error: "Could not add the company." };

  revalidatePath("/pulse");
  return { ok: true, data: company.id };
}

// ---- Cross-mailbox recovery affordances ----------------------------------------

// A founder email that landed in the DEALS inbox: file it as a portfolio update
// without disturbing the deal row. Never automatic — a follow-on deck to the
// deals address is still a deal until the partner says otherwise.
export async function fileMessageInPulse(
  messageId: string,
  companyId?: string,
): Promise<ActionResult<string | null>> {
  const supabase = await createClient();
  const { data: msg } = await supabase
    .from("inbound_messages")
    .select("id, fund_id")
    .eq("id", messageId)
    .maybeSingle();
  if (!msg) return { ok: false, error: "Email not found." };
  const accessErr = await writeAccessError(msg.fund_id);
  if (accessErr) return { ok: false, error: accessErr };

  try {
    const { updateId } = await ingestPulseUpdate(messageId, { companyId, source: "forward" });
    revalidatePath("/pulse");
    return { ok: true, data: updateId };
  } catch (e) {
    console.error("[pulse] fileMessageInPulse failed:", e);
    return { ok: false, error: "Could not file this email in Pulse." };
  }
}

// An updates-mailbox email that is really a deal: hand it to the Flow
// extraction pipeline and drop the Pulse row. Idempotent on the Flow side
// (one profile per message).
export async function sendUpdateToFlow(updateId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: update } = await supabase
    .from("pulse_updates")
    .select("id, message_id, fund_id")
    .eq("id", updateId)
    .maybeSingle();
  if (!update) return { ok: false, error: "Update not found." };
  if (!update.message_id) {
    return { ok: false, error: "Manual uploads cannot move to Flow. Add the deal there instead." };
  }
  const accessErr = await writeAccessError(update.fund_id);
  if (accessErr) return { ok: false, error: accessErr };

  const svc = createServiceClient();
  const { error: delErr } = await svc.from("pulse_updates").delete().eq("id", updateId);
  if (delErr) return { ok: false, error: "Could not move this email." };

  const messageId = update.message_id;
  after(async () => {
    try {
      await extractCompanyProfile(messageId);
    } catch (e) {
      console.error(`[pulse] send-to-flow extraction failed for ${messageId}:`, e);
    }
  });
  revalidatePath("/pulse");
  revalidatePath("/");
  return { ok: true, data: undefined };
}

// ---- Unassigned-update attribution ---------------------------------------------

// The partner names the company; optionally teach the sender so the next update
// routes itself. Extraction then proceeds on the Pulse cron (it only claims
// assigned updates — a dictionary needs a company).
export async function assignUpdateToCompany(
  updateId: string,
  companyId: string,
  teachSender = true,
): Promise<ActionResult> {
  const supabase = await createClient();
  const [{ data: update }, { data: company }] = await Promise.all([
    supabase
      .from("pulse_updates")
      .select("id, sender_email, pulse_company_id, user_id, fund_id")
      .eq("id", updateId)
      .maybeSingle(),
    supabase
      .from("pulse_companies")
      .select("id, founder_emails, user_id, fund_id")
      .eq("id", companyId)
      .maybeSingle(),
  ]);
  if (!update) return { ok: false, error: "Update not found." };
  if (!company) return { ok: false, error: "Company not found." };
  if (update.pulse_company_id) return { ok: false, error: "This update is already assigned." };
  // RLS makes both VISIBLE to a multi-fund member; linking them must not cross
  // scopes (the update's observations inherit ITS scope).
  if (update.user_id !== company.user_id || update.fund_id !== company.fund_id) {
    return { ok: false, error: "That company belongs to a different workspace." };
  }
  const accessErr = await writeAccessError(update.fund_id);
  if (accessErr) return { ok: false, error: accessErr };

  const svc = createServiceClient();
  const { error } = await svc
    .from("pulse_updates")
    .update({ pulse_company_id: companyId })
    .eq("id", updateId);
  if (error) return { ok: false, error: "Could not assign the update." };

  // Assignment unblocks extraction; kick it so the queue fills within seconds.
  after(() => kickPulseWork({ updateId }));

  const companyPatch: { last_update_at: string; founder_emails?: Json } = {
    last_update_at: new Date().toISOString(),
  };
  if (teachSender && update.sender_email) {
    const emails = new Set(asEmails(company.founder_emails));
    emails.add(update.sender_email.toLowerCase());
    companyPatch.founder_emails = [...emails] as unknown as Json;
  }
  await svc.from("pulse_companies").update(companyPatch).eq("id", companyId);

  revalidatePath("/pulse");
  return { ok: true, data: undefined };
}

// Reset a stuck/failed update and kick extraction again (the Try again button).
export async function retryUpdateExtraction(updateId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: update } = await supabase
    .from("pulse_updates")
    .select("id, status, fund_id")
    .eq("id", updateId)
    .maybeSingle();
  if (!update) return { ok: false, error: "Update not found." };
  if (!["extraction_stuck", "failed", "extracted"].includes(update.status)) {
    return { ok: false, error: "This update is still being processed." };
  }
  const accessErr = await writeAccessError(update.fund_id);
  if (accessErr) return { ok: false, error: accessErr };

  const svc = createServiceClient();
  const { error } = await svc
    .from("pulse_updates")
    .update({ status: "parsed", extraction_attempt_count: 0, error: null, started_at: null })
    .eq("id", updateId);
  if (error) return { ok: false, error: "Could not retry." };

  after(() => kickPulseWork({ updateId }));
  revalidatePath("/pulse");
  return { ok: true, data: undefined };
}

// ---- Company settings -------------------------------------------------------------

export interface PulseCompanySettings {
  cadence?: "monthly" | "quarterly";
  cadenceDueDays?: number;
  rightsNotes?: string | null;
  founderEmails?: string[];
  status?: "active" | "paused" | "exited";
  name?: string;
  domain?: string | null;
}

export async function updatePulseCompanySettings(
  companyId: string,
  settings: PulseCompanySettings,
): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }
  const { data: company } = await supabase
    .from("pulse_companies")
    .select("id, fund_id")
    .eq("id", companyId)
    .maybeSingle();
  if (!company) return { ok: false, error: "Company not found." };
  if (company.fund_id) {
    const { data: member } = await supabase
      .from("fund_members")
      .select("role")
      .eq("fund_id", company.fund_id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!member || member.role === "viewer") {
      return { ok: false, error: "Only fund members can edit settings. Viewers are read-only." };
    }
  }

  const patch: {
    cadence?: string;
    cadence_due_days?: number;
    rights_notes?: string | null;
    founder_emails?: Json;
    status?: string;
    name?: string;
    domain?: string | null;
  } = {};
  if (settings.cadence) patch.cadence = settings.cadence;
  if (settings.cadenceDueDays != null && Number.isFinite(settings.cadenceDueDays)) {
    patch.cadence_due_days = Math.min(120, Math.max(1, Math.round(settings.cadenceDueDays)));
  }
  if (settings.rightsNotes !== undefined) {
    patch.rights_notes = settings.rightsNotes?.trim() || null;
  }
  if (settings.founderEmails) {
    patch.founder_emails = [
      ...new Set(settings.founderEmails.map((e) => e.trim().toLowerCase()).filter(Boolean)),
    ] as unknown as Json;
  }
  if (settings.status) patch.status = settings.status;
  if (settings.name?.trim()) patch.name = settings.name.trim();
  if (settings.domain !== undefined) {
    patch.domain =
      settings.domain
        ?.trim()
        .toLowerCase()
        .replace(/^www\./, "") || null;
  }
  if (Object.keys(patch).length === 0) return { ok: true, data: undefined };

  const svc = createServiceClient();
  const { error } = await svc.from("pulse_companies").update(patch).eq("id", companyId);
  if (error) return { ok: false, error: "Could not save the settings." };

  revalidatePath(`/pulse/${companyId}`);
  revalidatePath("/pulse");
  return { ok: true, data: undefined };
}

// Re-write this week's brief page for one company (the Refresh affordance).
// The write is handed to the cron's fenced page drain, never run inline:
// writeBriefPage is up to four deep model calls plus their retry loops, well
// past a server action's budget (the kickPulseWork doctrine), and a killed
// invocation left the row untouched with nothing to show for the click.
export async function refreshBriefPage(companyId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: company } = await supabase
    .from("pulse_companies")
    .select("id, fund_id")
    .eq("id", companyId)
    .maybeSingle();
  if (!company) return { ok: false, error: "Company not found." };
  const accessErr = await writeAccessError(company.fund_id);
  if (accessErr) return { ok: false, error: accessErr };

  const svc = createServiceClient();
  const { data: page } = await svc
    .from("pulse_brief_pages")
    .select("id, status")
    .eq("pulse_company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!page) return { ok: false, error: "No brief yet. The Monday brief builds automatically." };
  if (page.status === "queued" || page.status === "running") return { ok: true, data: undefined };

  // Clearing the fence hands the page to the next drain; the minutely cron is
  // the guarantee, and the panel shows the writing state until it lands.
  // Guard the write on the same statuses the read checked. Without it a Refresh
  // landing between the drain's claim and its terminal write clears started_at
  // under a live worker, so the next tick's is-null fence matches and two
  // writeBriefPage runs race, each clobbering the other's page.
  const { error } = await svc
    .from("pulse_brief_pages")
    .update({ status: "queued", started_at: null, error: null })
    .eq("id", page.id)
    .in("status", ["ready", "fallback", "failed"]);
  if (error) {
    console.error("[pulse] brief refresh failed:", error);
    return { ok: false, error: "Could not rebuild the brief." };
  }

  revalidatePath(`/pulse/${companyId}`);
  return { ok: true, data: undefined };
}

// ---- Chase drafts (copy-only) -----------------------------------------------------

// Draft a nudge for a silent founder. Inputs are names + the fund's own
// cadence/rights settings; ledger figures and flags NEVER enter the prompt.
// Stored and returned for copying; no send path exists.
export async function draftChase(
  companyId: string,
): Promise<ActionResult<{ subject: string; body: string }>> {
  const supabase = await createClient();
  const { data: company } = await supabase
    .from("pulse_companies")
    .select(
      "id, name, fund_id, cadence, cadence_due_days, rights_notes, last_update_at, founder_emails, funds(name)",
    )
    .eq("id", companyId)
    .maybeSingle();
  if (!company) return { ok: false, error: "Company not found." };
  const accessErr = await writeAccessError(company.fund_id);
  if (accessErr) return { ok: false, error: accessErr };

  const fund = Array.isArray(company.funds) ? company.funds[0] : company.funds;
  const silentDays = company.last_update_at
    ? Math.floor((Date.now() - new Date(company.last_update_at).getTime()) / 86_400_000)
    : null;
  const { draftChaseEmail } = await import("./chase");
  const draft = await draftChaseEmail({
    founderName: null,
    companyName: company.name,
    workspaceName: fund?.name ?? null,
    cadence: (company.cadence as "monthly" | "quarterly") ?? "monthly",
    cadenceDueDays: company.cadence_due_days ?? 45,
    rightsNotes: company.rights_notes,
    silentDays,
  });

  const svc = createServiceClient();
  const { error } = await svc.from("pulse_chase_drafts").insert({
    pulse_company_id: companyId,
    subject: draft.subject,
    body: draft.body,
    basis: draft.basis as unknown as Json,
  });
  if (error) console.error("[pulse] chase draft store failed:", error);

  revalidatePath(`/pulse/${companyId}`);
  return { ok: true, data: { subject: draft.subject, body: draft.body } };
}

// ---- Manual upload / backfill ----------------------------------------------------

const sanitizeFilename = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, "_");
const MAX_UPLOAD_BYTES = 40 * 1024 * 1024;
const MAX_UPLOAD_FILES = 10;

// Add an update by hand: an optional note plus files (board decks, KPI sheets,
// financial PDFs). `backfill` marks historical material being caught up. The
// same pipeline as email: fingerprint dedup, file parsing on the Pulse cron,
// then extraction and review.
export async function addPulseUpdate(
  companyId: string,
  formData: FormData,
  backfill = false,
): Promise<ActionResult<string>> {
  const supabase = await createClient();
  const { data: company } = await supabase
    .from("pulse_companies")
    .select("id, user_id, fund_id")
    .eq("id", companyId)
    .maybeSingle();
  if (!company) return { ok: false, error: "Company not found." };
  const accessErr = await writeAccessError(company.fund_id);
  if (accessErr) return { ok: false, error: accessErr };

  const note = String(formData.get("note") ?? "").trim();
  const files = formData
    .getAll("files")
    .filter((f): f is File => f instanceof File && f.size > 0)
    .slice(0, MAX_UPLOAD_FILES);
  if (!note && files.length === 0) {
    return { ok: false, error: "Add a note or at least one file." };
  }
  for (const f of files) {
    if (f.size > MAX_UPLOAD_BYTES) {
      return { ok: false, error: `${f.name} is too large (40MB max).` };
    }
    if (detectStrategy(f.name, f.type) === "rejected") {
      return {
        ok: false,
        error: `${f.name} is not a supported type. Use PDF, Word, slides, spreadsheets, or text.`,
      };
    }
  }

  const svc = createServiceClient();
  const fingerprint = updateFingerprint(
    [],
    note,
    files.map((f) => ({ filename: f.name, contentLength: f.size })),
  );

  const { data: inserted, error: insErr } = await svc
    .from("pulse_updates")
    .insert({
      pulse_company_id: companyId,
      user_id: company.user_id,
      fund_id: company.fund_id,
      source: backfill ? "backfill" : "upload",
      subject: note ? note.slice(0, 120) : `Uploaded ${files.length} file(s)`,
      body_text: note,
      content_fingerprint: fingerprint,
      status: "received",
    })
    .select("id")
    .single();
  if (insErr?.code === "23505") {
    return { ok: false, error: "This update is already in Pulse." };
  }
  if (insErr || !inserted) return { ok: false, error: "Could not add the update." };

  const scope = company.fund_id ? `fund/${company.fund_id}` : `user/${company.user_id}`;
  let queued = 0;
  for (const f of files) {
    try {
      const bytes = Buffer.from(await f.arrayBuffer());
      const path = `${scope}/${companyId}/${inserted.id}/${crypto.randomUUID()}-${sanitizeFilename(f.name)}`;
      const up = await svc.storage
        .from("pulse-updates")
        .upload(path, bytes, { contentType: f.type || "application/octet-stream", upsert: true });
      if (up.error) throw up.error;
      const { error: fileErr } = await svc.from("pulse_update_files").insert({
        update_id: inserted.id,
        filename: f.name,
        content_type: f.type || null,
        content_length: f.size,
        storage_path: path,
        bucket: "pulse-updates",
        content_fingerprint: fileFingerprint(f.name, f.size),
        parse_status: "queued",
      });
      if (fileErr && fileErr.code !== "23505") throw fileErr;
      if (!fileErr) queued++;
    } catch (e) {
      console.error(`[pulse] upload failed for ${f.name}:`, e);
    }
  }

  await svc
    .from("pulse_updates")
    .update({ status: queued > 0 ? "parsing" : "parsed" })
    .eq("id", inserted.id);
  await svc
    .from("pulse_companies")
    .update({ last_update_at: new Date().toISOString() })
    .eq("id", companyId);

  // Best-effort immediate parse, then an extraction kick once the files are
  // through; the minutely cron is the guarantee for both.
  const updateId = inserted.id;
  after(async () => {
    try {
      await advancePulseParses();
      await kickPulseWork({ updateId });
    } catch (e) {
      console.error("[pulse] inline parse kick failed:", e);
    }
  });

  revalidatePath("/pulse");
  revalidatePath(`/pulse/${companyId}`);
  return { ok: true, data: inserted.id };
}
