import type { WebhookEventPayload } from "resend";
import { domainOf, localpartOf, parseEmailAddress } from "@/lib/inbound/mailbox";
import { inboundDomain } from "@/lib/inbound/queries";
import { verifyInboundWebhook } from "@/lib/inbound/resend";
import { createServiceClient } from "@/lib/supabase/service";

// Public endpoint — Resend posts every inbound email here (catch-all on the
// domain). It is excluded from the auth proxy (see src/proxy.ts) and verifies
// its own Svix signature. Node runtime: needs the raw body + crypto verify.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  // 1. Raw body FIRST — JSON-parsing before verify would break the HMAC.
  const payload = await req.text();
  const headers = {
    id: req.headers.get("svix-id") ?? "",
    timestamp: req.headers.get("svix-timestamp") ?? "",
    signature: req.headers.get("svix-signature") ?? "",
  };

  // 2. Verify the signature.
  let event: WebhookEventPayload;
  try {
    event = verifyInboundWebhook(payload, headers);
  } catch (err) {
    console.warn("[inbound] verification failed:", err instanceof Error ? err.message : err);
    return new Response("invalid signature", { status: 400 });
  }

  // We only subscribe to email.received; ack anything else so Svix stops retrying.
  if (event.type !== "email.received") {
    return new Response("ignored", { status: 200 });
  }
  const data = event.data;
  const dedupKey = headers.id || data.email_id;
  const db = createServiceClient();

  // 3. Idempotency: claim the event. A replay (same svix-id) acks immediately.
  const { error: evErr } = await db
    .from("inbound_events")
    .insert({ svix_id: dedupKey, resend_email_id: data.email_id });
  if (evErr) {
    if (evErr.code === "23505") return new Response("ok (duplicate)", { status: 200 });
    console.error("[inbound] failed to record event:", evErr);
    return new Response("error", { status: 500 }); // 5xx => Svix retries
  }

  try {
    // 4. Route to a mailbox: first recipient (to > cc > bcc) on our domain whose
    //    localpart matches a minted mailbox.
    const recipients = [...(data.to ?? []), ...(data.cc ?? []), ...(data.bcc ?? [])];
    const ourDomain = inboundDomain();
    const localparts = [
      ...new Set(
        recipients
          .map((r) => parseEmailAddress(r).email)
          .filter((e) => domainOf(e) === ourDomain)
          .map((e) => localpartOf(e))
          .filter(Boolean),
      ),
    ];

    let mailbox: { id: string; user_id: string | null; fund_id: string | null } | null = null;
    if (localparts.length > 0) {
      const { data: rows, error } = await db
        .from("mailboxes")
        .select("id, user_id, fund_id, localpart")
        .in("localpart", localparts);
      if (error) throw error;
      for (const lp of localparts) {
        const found = rows?.find((r) => r.localpart === lp);
        if (found) {
          mailbox = found;
          break;
        }
      }
    }

    if (!mailbox) {
      // Catch-all delivers mail for unknown localparts too — ack and drop.
      console.warn("[inbound] no mailbox for recipients:", localparts.join(", ") || "(none)");
      return new Response("ok (no mailbox)", { status: 200 });
    }

    // 5. Persist metadata only; the cron job fetches body + attachments and runs
    //    extraction. Return 200 fast so Svix doesn't time out and retry.
    const from = parseEmailAddress(data.from);
    const { error: msgErr } = await db.from("inbound_messages").insert({
      mailbox_id: mailbox.id,
      user_id: mailbox.user_id,
      fund_id: mailbox.fund_id,
      resend_email_id: data.email_id,
      svix_id: dedupKey,
      message_id: data.message_id,
      from_name: from.name,
      from_email: from.email,
      to_addrs: data.to ?? [],
      cc_addrs: data.cc ?? [],
      subject: data.subject,
      status: "received",
    });
    // Message-level idempotency backstop: if a prior attempt's insert actually
    // committed (e.g. a timeout after commit, then the marker rollback below let
    // Svix retry), the unique index on svix_id makes this attempt a 23505. The
    // message already exists, so that is success, not an error.
    if (msgErr?.code === "23505") return new Response("ok (duplicate message)", { status: 200 });
    if (msgErr) throw msgErr;

    return new Response("ok", { status: 200 });
  } catch (err) {
    // Roll back the idempotency marker so Svix's retry reprocesses cleanly.
    // Safe against duplicates: inbound_messages(svix_id) is unique, so a retry
    // that re-runs after a committed insert lands in the 23505 branch above.
    console.error("[inbound] processing failed, rolling back event marker:", err);
    await db.from("inbound_events").delete().eq("svix_id", dedupKey);
    return new Response("error", { status: 500 });
  }
}
