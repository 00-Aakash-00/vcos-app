import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { isDeckLike } from "./ingest";

// Create a non-email intake (manual / api / website) for a scope's mailbox: an
// inbound_messages row plus an optional stored deck attachment. The body text +
// any submitted fields become the grounding context for extraction, so these
// flow through the exact same parse -> extract pipeline as emails.
export interface IntakeInput {
  userId: string | null;
  fundId: string | null;
  source: "manual" | "api" | "website";
  fromName?: string | null;
  subject?: string | null;
  bodyText?: string | null;
  notes?: string | null;
  submission?: Record<string, unknown> | null;
  deck?: { bytes: Buffer; filename: string; contentType: string } | null;
}

export async function createIntake(input: IntakeInput): Promise<string> {
  const db = createServiceClient();
  const scope = input.fundId
    ? { column: "fund_id", value: input.fundId }
    : { column: "user_id", value: input.userId ?? "" };
  const { data: mb, error: mailboxError } = await db
    .from("mailboxes")
    .select("id")
    .eq("purpose", "deals")
    .eq(scope.column, scope.value)
    .maybeSingle();
  if (mailboxError) throw mailboxError;
  if (!mb) throw new Error("No mailbox for this scope.");

  const { data: msg, error } = await db
    .from("inbound_messages")
    .insert({
      mailbox_id: mb.id,
      user_id: input.userId,
      fund_id: input.fundId,
      source: input.source,
      from_name: input.fromName ?? null,
      subject: input.subject ?? null,
      body_text: input.bodyText ?? null,
      notes: input.notes ?? null,
      submission: (input.submission ?? null) as unknown as Json,
      status: "fetched",
      forwarding_chain: [],
    })
    .select("id")
    .single();
  if (error || !msg) throw error ?? new Error("Intake insert failed.");

  if (input.deck && input.deck.bytes.byteLength > 0) {
    const scopeDir = input.fundId ? `fund/${input.fundId}` : `user/${input.userId}`;
    const safe = input.deck.filename.replace(/[^a-zA-Z0-9._-]/g, "_") || "deck";
    const path = `${scopeDir}/${msg.id}/${safe}`;
    const up = await db.storage
      .from("inbound-attachments")
      .upload(path, input.deck.bytes, { contentType: input.deck.contentType, upsert: true });
    if (!up.error) {
      const deck = isDeckLike(input.deck.filename, input.deck.contentType);
      await db.from("inbound_attachments").insert({
        message_id: msg.id,
        filename: input.deck.filename,
        content_type: input.deck.contentType,
        content_length: input.deck.bytes.byteLength,
        kind: deck ? "deck" : "other",
        storage: "supabase_storage",
        storage_path: path,
        parse_status: deck ? "queued" : "skipped",
      });
    } else {
      console.error("[intake] deck upload failed:", up.error);
    }
  }
  return msg.id;
}
