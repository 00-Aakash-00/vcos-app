// Pulse intake: turn a fetched+parsed inbound message from an updates-purpose
// mailbox into a pulse_updates row. Deterministic: fingerprint dedup (a second
// partner forwarding the same founder email becomes a sighting, minting
// nothing), pure-code company attribution (route.ts), and pulse_update_files
// rows for the spreadsheet attachments the deal pipeline ignores. KPI
// extraction itself happens later, on the Pulse cron.

import { createHash } from "node:crypto";
import { detectStrategy } from "@/lib/clarity/documents/doc-types";
import type { ChainHop } from "@/lib/inbound/forwarding";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { founderHop, matchPulseCompany, type RoutableCompany } from "./route";

// The founder's own content of a (possibly forwarded) body: everything from
// the first forwarding marker down — partners' "FYI" commentary above the
// marker differs per forward and must not enter the fingerprint. No marker but
// a quoted block: the quoted block is the content. Neither: the whole body
// (a direct founder email).
export function founderContentOf(text: string): string {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].replace(/^[>\s]+/, "").trim();
    if (
      /forwarded message/i.test(t) ||
      /^from:\s/i.test(t) ||
      /\bon\b.{1,260}\bwrote\b\s*:?\s*$/i.test(t)
    ) {
      return lines.slice(i).join("\n");
    }
  }
  const quoted = lines.filter((l) => /^\s*>/.test(l));
  if (quoted.length >= 3) return quoted.join("\n");
  return text;
}

// Wrapper-invariant body normalization for fingerprinting: forwarding clients
// differ in quoting (">" prefixes vs inline), attribution lines, and header
// blocks; the founder's words underneath are what identifies the update.
export function normalizeUpdateBody(text: string): string {
  return text
    .split("\n")
    .map((l) => l.replace(/^[>\s]+/, ""))
    .filter((l) => {
      const t = l.trim();
      if (!t) return false;
      if (/^(from|to|cc|bcc|sent|date|subject):\s/i.test(t)) return false;
      if (/forwarded message/i.test(t)) return false;
      if (/\bon\b.{1,260}\bwrote\b\s*:?\s*$/i.test(t)) return false;
      return true;
    })
    .join("\n")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

interface AttachmentSig {
  filename: string | null;
  contentLength: number | null;
}

// The update identity: founder-side sender + normalized body + attachment
// signature. Two partners forwarding the same founder email collide here; the
// same founder sending a NEW month's update does not.
export function updateFingerprint(
  chain: ChainHop[],
  bodyText: string,
  attachments: AttachmentSig[],
): string {
  const origin = founderHop(chain)?.email ?? chain[0]?.email ?? "";
  const attSig = attachments
    .map((a) => `${(a.filename ?? "").toLowerCase()}:${a.contentLength ?? 0}`)
    .sort()
    .join("|");
  return createHash("sha256")
    .update(`${origin}\n${normalizeUpdateBody(founderContentOf(bodyText))}\n${attSig}`)
    .digest("hex");
}

// Per-file fingerprint (no byte access at intake): name + size identifies the
// same file re-forwarded or re-uploaded well enough for parse dedup; collisions
// only cost a duplicate parse, never a wrong value.
export function fileFingerprint(filename: string | null, contentLength: number | null): string {
  return createHash("sha256")
    .update(`${(filename ?? "").toLowerCase()}:${contentLength ?? 0}`)
    .digest("hex");
}

function stripHtmlBasic(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const asChain = (raw: unknown): ChainHop[] => (Array.isArray(raw) ? (raw as ChainHop[]) : []);

const asEmails = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((e): e is string => typeof e === "string") : [];

export interface PulseIngestOptions {
  // Explicit attribution (the "File in Pulse" affordance on a deals-mailbox
  // message); skips matchPulseCompany.
  companyId?: string;
  // Source override; defaults to 'email' (direct) / 'forward' (quoted chain).
  source?: "email" | "forward" | "upload" | "backfill";
}

// Idempotent: keyed on message_id, then on the scope content fingerprint.
export async function ingestPulseUpdate(
  messageId: string,
  opts: PulseIngestOptions = {},
): Promise<{ updateId: string | null; deduped: boolean }> {
  const db = createServiceClient();
  const { data: msg, error } = await db
    .from("inbound_messages")
    .select(
      "id, user_id, fund_id, from_name, from_email, subject, body_text, body_html, forwarding_chain, received_at",
    )
    .eq("id", messageId)
    .single();
  if (error || !msg) throw error ?? new Error(`inbound_messages ${messageId} not found`);

  const markMessageDone = () =>
    db
      .from("inbound_messages")
      .update({ status: "extracted", processed_at: new Date().toISOString() })
      .eq("id", messageId);

  // Message-level idempotency (re-run after a crash).
  const { data: existingByMsg } = await db
    .from("pulse_updates")
    .select("id")
    .eq("message_id", messageId)
    .maybeSingle();
  if (existingByMsg) {
    await markMessageDone();
    return { updateId: existingByMsg.id, deduped: true };
  }

  const chain = asChain(msg.forwarding_chain);
  const bodyText = msg.body_text?.trim() ? msg.body_text : stripHtmlBasic(msg.body_html ?? "");
  const { data: atts } = await db
    .from("inbound_attachments")
    .select("id, filename, content_type, content_length, storage_path, kind, parse_status")
    .eq("message_id", messageId);
  const attachments = atts ?? [];

  const fingerprint = updateFingerprint(
    chain,
    bodyText,
    attachments.map((a) => ({ filename: a.filename, contentLength: a.content_length })),
  );

  // Content-level dedup: same update already in this scope -> record a sighting.
  // The append is read-modify-write, so an optimistic guard on updated_at (the
  // set_updated_at trigger bumps it on every write) retries instead of silently
  // losing a concurrent tick's sighting.
  for (let attempt = 0; attempt < 3; attempt++) {
    let dedupQuery = db
      .from("pulse_updates")
      .select("id, sightings, updated_at")
      .eq("content_fingerprint", fingerprint);
    dedupQuery = msg.fund_id
      ? dedupQuery.eq("fund_id", msg.fund_id)
      : dedupQuery.eq("user_id", msg.user_id ?? "");
    const { data: dup } = await dedupQuery.maybeSingle();
    if (!dup) break;

    const sightings = Array.isArray(dup.sightings) ? dup.sightings : [];
    sightings.push({
      messageId,
      forwardedBy: msg.from_email,
      at: new Date().toISOString(),
    } as unknown as Json);
    const { data: won } = await db
      .from("pulse_updates")
      .update({ sightings: sightings as Json })
      .eq("id", dup.id)
      .eq("updated_at", dup.updated_at)
      .select("id");
    if ((won?.length ?? 0) > 0) {
      await markMessageDone();
      return { updateId: dup.id, deduped: true };
    }
    // Lost the optimistic race; re-read and try once more.
  }

  // Attribution: explicit (File in Pulse) or deterministic chain matching.
  let companyId: string | null = opts.companyId ?? null;
  let routing: Json = null;
  if (!companyId) {
    let companiesQuery = db
      .from("pulse_companies")
      .select("id, name, domain, founder_emails")
      .eq("status", "active");
    companiesQuery = msg.fund_id
      ? companiesQuery.eq("fund_id", msg.fund_id)
      : companiesQuery.eq("user_id", msg.user_id ?? "");
    const { data: companies } = await companiesQuery;
    const routable: RoutableCompany[] = (companies ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      domain: c.domain,
      founderEmails: asEmails(c.founder_emails),
    }));
    const match = matchPulseCompany(chain, routable);
    companyId = match.companyId;
    routing = { matchedBy: match.matchedBy, matchedValue: match.matchedValue } as unknown as Json;
  }

  const origin = founderHop(chain);
  const source = opts.source ?? (chain.length > 1 ? "forward" : "email");

  const { data: inserted, error: insErr } = await db
    .from("pulse_updates")
    .insert({
      pulse_company_id: companyId,
      user_id: msg.user_id,
      fund_id: msg.fund_id,
      message_id: messageId,
      source,
      subject: msg.subject,
      body_text: bodyText.slice(0, 100_000),
      sender_name: origin?.name ?? msg.from_name,
      sender_email: origin?.email ?? msg.from_email,
      content_fingerprint: fingerprint,
      extraction: routing ? ({ routing } as Json) : null,
      status: "received",
    })
    .select("id")
    .single();
  // A racing tick inserted the same fingerprint or message first; that row wins.
  if (insErr?.code === "23505") {
    await markMessageDone();
    return { updateId: null, deduped: true };
  }
  if (insErr || !inserted) throw insErr ?? new Error("pulse_updates insert failed");

  // Spreadsheet attachments: the deal pipeline skips them (kind='other'); Pulse
  // parses them via E2B. Bytes stay in inbound-attachments; we track parse state
  // in pulse_update_files. Deck attachments are already LlamaParse'd by the
  // shared stage 2 — their markdown is read straight off inbound_attachments at
  // extraction time.
  let queuedFiles = 0;
  for (const a of attachments) {
    if (a.kind === "deck") continue;
    if (detectStrategy(a.filename ?? "", a.content_type) !== "tabular") continue;
    if (!a.storage_path) continue;
    const { error: fileErr } = await db.from("pulse_update_files").insert({
      update_id: inserted.id,
      filename: a.filename,
      content_type: a.content_type,
      content_length: a.content_length,
      storage_path: a.storage_path,
      bucket: "inbound-attachments",
      content_fingerprint: fileFingerprint(a.filename, a.content_length),
      parse_status: "queued",
    });
    if (fileErr && fileErr.code !== "23505") throw fileErr;
    if (!fileErr) queuedFiles++;
  }

  await db
    .from("pulse_updates")
    .update({ status: queuedFiles > 0 ? "parsing" : "parsed" })
    .eq("id", inserted.id);

  if (companyId) {
    await db
      .from("pulse_companies")
      .update({ last_update_at: msg.received_at })
      .eq("id", companyId);
  }

  await markMessageDone();
  return { updateId: inserted.id, deduped: false };
}
