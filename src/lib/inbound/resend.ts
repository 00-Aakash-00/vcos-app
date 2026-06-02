import { Resend, type WebhookEventPayload } from "resend";

// Server-only Resend client, reused across requests. The same client serves the
// inbound webhook (signature verification) and the cron processor
// (emails.receiving.get + attachments). Sending still happens via src/lib/email.
let client: Resend | null = null;

export function getResendClient(): Resend {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is not configured.");
  if (!client) client = new Resend(apiKey);
  return client;
}

// Verifies a Resend inbound webhook (Svix-signed) and returns the typed event.
// Synchronous in resend@6. Throws if the secret is missing or the signature
// doesn't verify (the caller maps that to a 400).
export function verifyInboundWebhook(
  payload: string,
  headers: { id: string; timestamp: string; signature: string },
): WebhookEventPayload {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) throw new Error("RESEND_WEBHOOK_SECRET is not configured.");
  return getResendClient().webhooks.verify({ payload, headers, webhookSecret: secret });
}
