"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireVerified } from "@/lib/auth/queries";
import { promoteMessageAttachments } from "@/lib/clarity/documents/promote";
import { ensureScoreQueued, kickScoreRun } from "@/lib/flow/score/run";
import { getActiveContext } from "@/lib/funds/context";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { stripHtml } from "./forwarding";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

type ReviewStatus = "extracted" | "reviewing" | "diligence" | "passed";

// Fields a reviewer can edit. Keys map into the `fields` Cell set; a subset also
// mirror to a denormalized column (for the Flow/Clarity list).
const EDITABLE_KEYS = [
  "company_name",
  "company_description",
  "elevator_pitch",
  "website",
  "industry",
  "business_model",
  "stage",
  "location",
  "traction",
  "funding_ask",
  "revenue",
  "headcount",
  "founded_year",
] as const;
const COLUMN_KEYS = new Set([
  "company_name",
  "elevator_pitch",
  "website",
  "business_model",
  "stage",
  "location",
]);

function humanCell(value: unknown) {
  const has = value !== null && value !== "" && !(Array.isArray(value) && value.length === 0);
  return {
    value: has ? value : null,
    status: has ? "confirmed" : "missing",
    confidence: has ? 1 : 0,
    evidence: null,
    source: has ? "human" : null,
  };
}

function domainFromWebsite(website: string): string | null {
  if (!website) return null;
  try {
    return new URL(website.startsWith("http") ? website : `https://${website}`).hostname.replace(
      /^www\./,
      "",
    );
  } catch {
    return null;
  }
}

// Persist reviewer edits to an inbound profile (the human-in-the-loop step:
// extraction is a suggestion; the reviewer confirms/corrects/adds). Edited fields
// become status "confirmed" / source "human" with full confidence, both in the
// Cell set and the denormalized columns. RLS gates write access.
export async function saveProfileEdits(
  profileId: string,
  edits: Record<string, string>,
): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { data: row, error } = await supabase
    .from("company_profiles")
    .select("fields")
    .eq("id", profileId)
    .maybeSingle();
  if (error || !row) return { ok: false, error: "Profile not found." };

  const fields: Record<string, unknown> =
    row.fields && typeof row.fields === "object"
      ? { ...(row.fields as Record<string, unknown>) }
      : {};
  const columns: Record<string, string | null> = {};

  for (const key of EDITABLE_KEYS) {
    if (!(key in edits)) continue;
    const text = (edits[key] ?? "").trim();
    if (key === "industry") {
      const arr = text
        ? text
            .split(",")
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean)
        : [];
      fields.industry = humanCell(arr.length ? arr : null);
      columns.industry = arr.length ? arr.join(", ") : null;
    } else if (key === "founded_year" || key === "headcount") {
      const n = text ? Number.parseInt(text, 10) : null;
      fields[key] = humanCell(n != null && Number.isFinite(n) ? n : null);
    } else {
      fields[key] = humanCell(text || null);
      if (COLUMN_KEYS.has(key)) columns[key] = text || null;
      if (key === "website") columns.domain = domainFromWebsite(text);
    }
  }

  const { error: upErr } = await supabase
    .from("company_profiles")
    .update({ ...columns, fields: fields as unknown as Json })
    .eq("id", profileId);
  if (upErr) return { ok: false, error: upErr.message };

  // The profile content changed: queue a re-score and hand the run to the dd
  // cron route (its duration budget fits a multi-minute score; a server
  // action's after() may not). Fingerprint no-ops make redundant kicks free.
  after(async () => {
    try {
      await ensureScoreQueued(createServiceClient(), profileId);
      await kickScoreRun(profileId);
    } catch (e) {
      console.error("[flow/score] rescore after edit failed:", e);
    }
  });

  revalidatePath("/");
  revalidatePath("/clarity");
  return { ok: true, data: undefined };
}

// Update a profile's review status. RLS (company_profiles_update: owner or fund
// member) authorizes this through the authenticated client — no service role.
export async function updateProfileStatus(
  profileId: string,
  status: ReviewStatus,
): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  // .select("id") so an RLS-filtered no-op is a failure, not a silent success. Without
  // it this reported ok on zero rows changed, and moveToDiligence would then promote
  // attachments for a deal whose status never actually moved.
  const { data, error } = await supabase
    .from("company_profiles")
    .update({ status })
    .eq("id", profileId)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!data?.length) return { ok: false, error: "Deal not found." };
  revalidatePath("/");
  revalidatePath("/clarity");
  revalidatePath(`/clarity/${profileId}`);
  return { ok: true, data: undefined };
}

// Move an inbound profile into due diligence — it leaves Flow's working set and
// appears in Clarity (with its files). This is the persisted version of the old
// local-only "move to diligence".
export async function moveToDiligence(profileId: string): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const result = await updateProfileStatus(profileId, "diligence");
  if (!result.ok) return result;

  // Materialise the email's attachments as real data-room documents. Off the critical
  // path: the reviewer sees the deal move immediately, and the existing parse ->
  // enrich -> rebuild-wiki pipeline picks the new rows up from there.
  after(async () => {
    try {
      const { promoted } = await promoteMessageAttachments(profileId);
      if (promoted > 0) revalidatePath(`/clarity/${profileId}`);
    } catch (e) {
      console.error("[flow] attachment promotion failed:", e);
    }
  });

  return result;
}

// Delete an inbound deal entirely: the profile, its provenance message and
// attachments, and every cascade child (scores, diligence, chat, wiki, generated
// docs). Pulse/Terms/Quarter links are ON DELETE SET NULL, so a promoted
// portfolio company or a drafted term sheet survives; only the inbound deal goes.
// company_profiles has no DELETE RLS policy, so we authorize via an authenticated
// read (owner or fund member) and then delete with the service client.
export async function deleteInboundDeal(profileId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in." };
  // Server Actions resolve by action ID, not by URL, so the proxy's email gate
  // never runs for them. Every entry point re-checks the claim itself.
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  // The authenticated read enforces RLS visibility (owner or fund member).
  const { data: profile } = await supabase
    .from("company_profiles")
    .select("id, user_id, fund_id, message_id")
    .eq("id", profileId)
    .maybeSingle();
  if (!profile) return { ok: false, error: "Deal not found." };

  let allowed = profile.user_id === user.id;
  if (!allowed && profile.fund_id) {
    const { data: m } = await supabase
      .from("fund_members")
      .select("role")
      .eq("fund_id", profile.fund_id)
      .eq("user_id", user.id)
      .maybeSingle();
    allowed = m?.role === "member" || m?.role === "admin";
  }
  if (!allowed) return { ok: false, error: "You do not have permission to delete this deal." };

  const svc = createServiceClient();

  // Collect storage paths before the cascade removes the rows.
  const inboundPaths: string[] = [];
  if (profile.message_id) {
    const { data: atts } = await svc
      .from("inbound_attachments")
      .select("storage_path")
      .eq("message_id", profile.message_id);
    for (const a of atts ?? []) if (a.storage_path) inboundPaths.push(a.storage_path);
  }
  const clarityPaths: string[] = [];
  const { data: docs } = await svc
    .from("clarity_documents")
    .select("storage_path")
    .eq("company_profile_id", profileId);
  for (const d of docs ?? []) if (d.storage_path) clarityPaths.push(d.storage_path);
  const { data: generated } = await svc
    .from("generated_documents")
    .select("storage_path")
    .eq("company_profile_id", profileId);
  for (const g of generated ?? []) if (g.storage_path) clarityPaths.push(g.storage_path);

  // Deleting the provenance message cascades to the profile, its attachments, and
  // every company_profile cascade child. A manually-added profile with no message
  // is deleted directly (its children still cascade).
  const del = profile.message_id
    ? await svc.from("inbound_messages").delete().eq("id", profile.message_id)
    : await svc.from("company_profiles").delete().eq("id", profileId);
  if (del.error) return { ok: false, error: del.error.message };

  // Best-effort storage cleanup; private orphans are harmless if a removal fails.
  if (inboundPaths.length) await svc.storage.from("inbound-attachments").remove(inboundPaths);
  if (clarityPaths.length) await svc.storage.from("clarity-documents").remove(clarityPaths);

  revalidatePath("/");
  revalidatePath("/clarity");
  return { ok: true, data: undefined };
}

// Short-lived signed URL to download a stored attachment. The authenticated select
// enforces RLS, but RLS admits the caller's personal rows AND every fund they belong
// to, so it is a visibility boundary and not a workspace one. Narrow to the ACTIVE
// workspace as well: this action just became reachable from Flow, where the drawer is
// always rendered inside one specific workspace's chrome.
export async function getAttachmentUrl(attachmentId: string): Promise<ActionResult<string>> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { context } = await getActiveContext();
  const { data: att, error } = await supabase
    .from("inbound_attachments")
    .select("storage_path, inbound_messages!inner(user_id, fund_id)")
    .eq("id", attachmentId)
    .maybeSingle();
  if (error || !att?.storage_path) return { ok: false, error: "Attachment not found." };
  const owner = att.inbound_messages as unknown as { fund_id: string | null } | null;
  const inScope =
    context.kind === "fund" ? owner?.fund_id === context.fund.id : owner?.fund_id == null;
  if (!inScope) return { ok: false, error: "Attachment not found." };

  const svc = createServiceClient();
  const { data: signed, error: signErr } = await svc.storage
    .from("inbound-attachments")
    .createSignedUrl(att.storage_path, 300);
  if (signErr || !signed) return { ok: false, error: "Could not create a download link." };
  return { ok: true, data: signed.signedUrl };
}

/** The email a deal arrived on, loaded only when the drawer asks for it. */
export interface OriginalEmail {
  source: string;
  fromName: string | null;
  fromEmail: string | null;
  toAddrs: string[];
  ccAddrs: string[];
  subject: string | null;
  receivedAt: string | null;
  /** The sender's own words: everything above the first forwarding marker. */
  bodyLead: string | null;
  /** The quoted trail beneath the marker, or null when the mail was not forwarded. */
  bodyQuoted: string | null;
  /** True when body_text was empty and this was derived from body_html. */
  fromHtml: boolean;
  truncated: boolean;
}

// Body cap, matching the storage cap Pulse already applies at intake.
const EMAIL_BODY_CAP = 100_000;

// Split a forwarded mail into the forwarder's own words and the quoted trail. The
// forwarder's line above the marker ("I led their pre-seed, worth 30 minutes") is
// usually the highest-signal sentence in a warm intro, so both halves are returned
// and the UI shows them together rather than hiding one.
function splitForwarded(text: string): { lead: string; quoted: string | null } {
  const marker = text.search(/^\s*(-{2,}\s*forwarded message\s*-{2,}|On .{1,260}\bwrote\b\s*:)/im);
  if (marker <= 0) return { lead: text, quoted: null };
  return { lead: text.slice(0, marker).trim(), quoted: text.slice(marker).trim() || null };
}

// The original email behind a deal, for the Flow drawer. Keyed on the PROFILE id and
// narrowed to the active workspace: RLS alone would let a deal from another fund the
// caller belongs to render inside this one's chrome.
export async function getOriginalEmail(
  profileId: string,
): Promise<ActionResult<OriginalEmail | null>> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { context } = await getActiveContext();
  let query = supabase
    .from("company_profiles")
    .select(
      "message_id, source, inbound_messages(from_name, from_email, to_addrs, cc_addrs, subject, body_text, body_html, received_at)",
    )
    .eq("id", profileId);
  query =
    context.kind === "fund" ? query.eq("fund_id", context.fund.id) : query.is("fund_id", null);
  const { data, error } = await query.maybeSingle();
  if (error || !data) return { ok: false, error: "Deal not found." };

  const m = data.inbound_messages as unknown as {
    from_name: string | null;
    from_email: string | null;
    to_addrs: string[] | null;
    cc_addrs: string[] | null;
    subject: string | null;
    body_text: string | null;
    body_html: string | null;
    received_at: string | null;
  } | null;
  if (!m) return { ok: true, data: null };

  const fromHtml = !m.body_text?.trim() && !!m.body_html?.trim();
  const raw = (m.body_text?.trim() ? m.body_text : fromHtml ? stripHtml(m.body_html ?? "") : "")
    .replace(/\r\n/g, "\n")
    .trim();
  const truncated = raw.length > EMAIL_BODY_CAP;
  const body = truncated ? raw.slice(0, EMAIL_BODY_CAP) : raw;
  const { lead, quoted } = body ? splitForwarded(body) : { lead: "", quoted: null };

  return {
    ok: true,
    data: {
      source: data.source,
      fromName: m.from_name,
      fromEmail: m.from_email,
      toAddrs: m.to_addrs ?? [],
      ccAddrs: m.cc_addrs ?? [],
      subject: m.subject,
      receivedAt: m.received_at,
      bodyLead: lead || null,
      bodyQuoted: quoted,
      fromHtml,
      truncated,
    },
  };
}
