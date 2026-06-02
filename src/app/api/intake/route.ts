import { after } from "next/server";
import { processIntakeNow } from "@/lib/inbound/actions";
import { verifyApiKey } from "@/lib/inbound/api-keys";
import { createIntake } from "@/lib/inbound/intake";

// Public intake endpoint. Companies submit via a form on the customer's website
// (or a direct API call) using an API key. Excluded from the auth proxy; CORS-open
// because it's key-authenticated, not cookie-authenticated. Node runtime: handles
// multipart uploads.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

const RESERVED = new Set([
  "api_key",
  "apikey",
  "company_name",
  "company",
  "deck",
  "pitch_deck",
  "file",
  "source",
  "message",
  "notes",
  "website",
  "url",
  "name",
  "contact_name",
  "email",
  "contact_email",
]);

export async function POST(req: Request): Promise<Response> {
  // 1. Authenticate the API key (Authorization: Bearer, or an api_key form field).
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ ok: false, error: "Expected multipart/form-data." }, 400);
  }
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();
  const rawKey = bearer || String(form.get("api_key") ?? form.get("apikey") ?? "").trim();
  const scope = await verifyApiKey(rawKey);
  if (!scope) return json({ ok: false, error: "Invalid or revoked API key." }, 401);

  // 2. Required + known fields.
  const company = String(form.get("company_name") ?? form.get("company") ?? "").trim();
  if (!company) return json({ ok: false, error: "company_name is required." }, 400);
  const website = String(form.get("website") ?? form.get("url") ?? "").trim();
  const message = String(form.get("message") ?? form.get("notes") ?? "").trim();
  const contactName = String(form.get("name") ?? form.get("contact_name") ?? "").trim();
  const contactEmail = String(form.get("email") ?? form.get("contact_email") ?? "").trim();
  const source =
    String(form.get("source") ?? "")
      .trim()
      .toLowerCase() === "api"
      ? "api"
      : "website";

  // 3. Dynamic optional fields -> submission jsonb.
  const submission: Record<string, string> = {};
  for (const [key, value] of form.entries()) {
    if (RESERVED.has(key)) continue;
    if (typeof value === "string" && value.trim()) submission[key] = value.trim();
  }
  if (contactName) submission.contact_name = contactName;
  if (contactEmail) submission.contact_email = contactEmail;

  // 4. Optional deck upload.
  const fileEntry = form.get("deck") ?? form.get("pitch_deck") ?? form.get("file");
  let deck: { bytes: Buffer; filename: string; contentType: string } | null = null;
  if (fileEntry instanceof File && fileEntry.size > 0) {
    deck = {
      bytes: Buffer.from(await fileEntry.arrayBuffer()),
      filename: fileEntry.name || "deck.pdf",
      contentType: fileEntry.type || "application/octet-stream",
    };
  }

  // 5. Grounding body for extraction (company + submitted details).
  const bodyLines = [
    `Company: ${company}`,
    website ? `Website: ${website}` : "",
    message ? `Message: ${message}` : "",
    ...Object.entries(submission).map(([k, v]) => `${k}: ${v}`),
  ].filter(Boolean);

  let messageId: string;
  try {
    messageId = await createIntake({
      userId: scope.userId,
      fundId: scope.fundId,
      source,
      fromName: contactName || company,
      subject: company,
      bodyText: bodyLines.join("\n"),
      notes: message || null,
      submission: { company_name: company, website: website || null, ...submission },
      deck,
    });
  } catch (e) {
    console.error("[intake] createIntake failed:", e);
    return json({ ok: false, error: "Could not record the submission." }, 500);
  }

  // 6. Process after the response so the submitter's form gets a fast ack.
  after(async () => {
    try {
      await processIntakeNow(messageId);
    } catch (e) {
      console.error("[intake] async processing failed (cron will retry):", e);
    }
  });

  return json({ ok: true, id: messageId, source }, 200);
}
