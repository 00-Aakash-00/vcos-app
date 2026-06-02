import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { reconstructChain } from "./forwarding";
import { parseEmailAddress } from "./mailbox";
import { getResendClient } from "./resend";

const BUCKET = "inbound-attachments";

// Deck-like attachments get queued for LlamaParse; everything else is stored but
// skipped by the parser.
const DECK_EXTS = new Set(["pdf", "ppt", "pptx", "key", "keynote", "doc", "docx", "odp"]);
const DECK_TYPE_PATTERNS = [
  /pdf/,
  /presentation/,
  /powerpoint/,
  /keynote/,
  /msword/,
  /wordprocessingml/,
];

export function isDeckLike(
  filename: string | null | undefined,
  contentType: string | null | undefined,
): boolean {
  const ext = (filename?.split(".").pop() ?? "").toLowerCase();
  if (DECK_EXTS.has(ext)) return true;
  const ct = (contentType ?? "").toLowerCase();
  return DECK_TYPE_PATTERNS.some((re) => re.test(ct));
}

// Stage `received` -> `fetched`: pull the full email (body, headers, attachments)
// via Resend, reconstruct the forwarding chain deterministically, store the body
// + headers, and download every attachment into Supabase Storage. Idempotent: a
// re-run on an already-fetched message is a no-op.
export async function fetchInboundMessage(messageId: string): Promise<void> {
  const db = createServiceClient();
  const { data: msg, error } = await db
    .from("inbound_messages")
    .select("id, resend_email_id, user_id, fund_id, from_name, from_email, status")
    .eq("id", messageId)
    .single();
  if (error || !msg) throw error ?? new Error(`inbound_messages ${messageId} not found`);
  if (msg.status !== "received") return; // already advanced
  // Only email intakes reach this fetch path; they always carry a Resend id.
  if (!msg.resend_email_id) throw new Error(`inbound_messages ${messageId} has no resend_email_id`);

  const resend = getResendClient();
  const got = await resend.emails.receiving.get(msg.resend_email_id);
  if (got.error || !got.data) {
    throw new Error(`receiving.get failed: ${JSON.stringify(got.error ?? "no data")}`);
  }
  const email = got.data;

  // Lowercase the header keys so lookups are stable across providers.
  const rawHeaders = email.headers ?? {};
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawHeaders)) lower[k.toLowerCase()] = String(v);
  const references = (lower.references ?? "").split(/\s+/).filter(Boolean);

  const parsedFrom = parseEmailAddress(email.from);
  const fromName = msg.from_name ?? parsedFrom.name;
  const fromEmail = msg.from_email ?? parsedFrom.email;
  const chain = reconstructChain({
    fromName,
    fromEmail,
    bodyText: email.text,
    bodyHtml: email.html,
  });

  const { error: upErr } = await db
    .from("inbound_messages")
    .update({
      // Persist the authoritative sender from the fetched email (the webhook may
      // not have set it, e.g. simulated/backfilled rows) so the deal's "From" is
      // never blank. Coalesce: keep an existing value, else use the parsed one.
      from_name: fromName,
      from_email: fromEmail,
      body_text: email.text,
      body_html: email.html,
      raw_headers: rawHeaders,
      in_reply_to: lower["in-reply-to"] ?? null,
      references_ids: references.length ? references : null,
      forwarding_chain: chain as unknown as Json,
      status: "fetched",
    })
    .eq("id", messageId);
  if (upErr) throw upErr;

  // Download attachments (signed URLs expire in ~1h — fetch now, store now).
  const att = await resend.emails.receiving.attachments.list({ emailId: msg.resend_email_id });
  const list = att.data?.data ?? [];
  const scope = msg.fund_id ? `fund/${msg.fund_id}` : `user/${msg.user_id}`;

  for (const a of list) {
    const deck = isDeckLike(a.filename, a.content_type);
    try {
      const res = await fetch(a.download_url);
      if (!res.ok) throw new Error(`download HTTP ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      const safeName = (a.filename ?? a.id).replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${scope}/${messageId}/${a.id}-${safeName}`;
      const up = await db.storage.from(BUCKET).upload(path, bytes, {
        contentType: a.content_type,
        upsert: true,
      });
      if (up.error) throw up.error;

      await db.from("inbound_attachments").insert({
        message_id: messageId,
        resend_attachment_id: a.id,
        filename: a.filename ?? null,
        content_type: a.content_type,
        content_length: a.size,
        kind: deck ? "deck" : "other",
        storage: "supabase_storage",
        storage_path: path,
        parse_status: deck ? "queued" : "skipped",
      });
    } catch (e) {
      console.error(`[ingest] attachment ${a.id} failed:`, e);
      await db.from("inbound_attachments").insert({
        message_id: messageId,
        resend_attachment_id: a.id,
        filename: a.filename ?? null,
        content_type: a.content_type,
        content_length: a.size,
        kind: deck ? "deck" : "other",
        parse_status: "failed",
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }
}
