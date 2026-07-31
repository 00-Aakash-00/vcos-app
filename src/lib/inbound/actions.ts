import { ensureScoreQueued, sweepDealScores } from "@/lib/flow/score/run";
import { ingestPulseUpdate } from "@/lib/pulse/intake";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { runExtractionAgent } from "./agent";
import { EXTRACTION_MODEL } from "./extract";
import { fetchInboundMessage } from "./ingest";
import { materializeLinkDecks } from "./normalize";
import { pollDeckParse, startDeckParse } from "./parse";
import { reconcileProfile } from "./reconcile";
import type { SourceBlock } from "./types";

const FETCH_BATCH = 10;
// LlamaParse Starter plan allows 5 concurrent jobs account-wide: Flow keeps 3,
// Pulse owns 2 (pulse/parse.ts). Separate pools — neither can starve the other.
const PARSE_CONCURRENCY = 3;
const EXTRACT_BATCH = 5;

export interface AdvanceResult {
  fetched: number;
  failed: number;
  parseStarted: number;
  parsePolled: number;
  extracted: number;
}

// Single cron tick. Advances inbound work one stage at a time across messages, so
// no single invocation blocks on a long LlamaParse job (Karpathy: small,
// verifiable steps; serverless: never block one function on minutes of work).
// Each stage is independently retriable; a failure isolates to its row.
export async function advanceInbound(): Promise<AdvanceResult> {
  const db = createServiceClient();
  const result: AdvanceResult = {
    fetched: 0,
    failed: 0,
    parseStarted: 0,
    parsePolled: 0,
    extracted: 0,
  };

  // Stage 1 — received -> fetched (pull body + attachments via Resend).
  const { data: received } = await db
    .from("inbound_messages")
    .select("id")
    .eq("status", "received")
    .order("received_at", { ascending: true })
    .limit(FETCH_BATCH);

  for (const m of received ?? []) {
    try {
      await fetchInboundMessage(m.id);
      result.fetched++;
      // Materialize deck LINKS (Google Slides, etc.) into queued deck attachments.
      try {
        await materializeLinkDecks(m.id);
      } catch (e) {
        console.error(`[cron] link materialization failed for ${m.id}:`, e);
      }
    } catch (e) {
      result.failed++;
      await db
        .from("inbound_messages")
        .update({ status: "failed", error: e instanceof Error ? e.message : String(e) })
        .eq("id", m.id);
      console.error(`[cron] fetch failed for ${m.id}:`, e);
    }
  }

  // Stage 2a — poll in-flight deck parses.
  const { data: parsing } = await db
    .from("inbound_attachments")
    .select("id")
    .eq("parse_status", "parsing")
    .limit(20);
  for (const a of parsing ?? []) {
    try {
      await pollDeckParse(a.id);
      result.parsePolled++;
    } catch (e) {
      console.error(`[cron] poll parse failed for ${a.id}:`, e);
    }
  }

  // Stage 2b — start queued deck parses up to the concurrency cap.
  const { count: inflight } = await db
    .from("inbound_attachments")
    .select("id", { count: "exact", head: true })
    .eq("parse_status", "parsing");
  const slots = Math.max(0, PARSE_CONCURRENCY - (inflight ?? 0));
  if (slots > 0) {
    const { data: queued } = await db
      .from("inbound_attachments")
      .select("id")
      .eq("parse_status", "queued")
      .eq("kind", "deck")
      .order("created_at", { ascending: true })
      .limit(slots);
    for (const a of queued ?? []) {
      try {
        await startDeckParse(a.id);
        result.parseStarted++;
      } catch (e) {
        await db
          .from("inbound_attachments")
          .update({ parse_status: "failed", error: e instanceof Error ? e.message : String(e) })
          .eq("id", a.id);
        console.error(`[cron] start parse failed for ${a.id}:`, e);
      }
    }
  }

  // Stage 2c — promote fetched messages whose decks are all done to `parsed`
  // (ready to extract). Zero-deck messages (website/text-only) pass immediately.
  const { data: fetched } = await db
    .from("inbound_messages")
    .select("id")
    .eq("status", "fetched")
    .limit(20);
  for (const m of fetched ?? []) {
    const { count: pending } = await db
      .from("inbound_attachments")
      .select("id", { count: "exact", head: true })
      .eq("message_id", m.id)
      .in("parse_status", ["queued", "parsing"]);
    if ((pending ?? 0) === 0) {
      await db.from("inbound_messages").update({ status: "parsed" }).eq("id", m.id);
    }
  }

  // Stage 3 — route parsed messages by mailbox PURPOSE: founder updates
  // (updates-purpose mailboxes) go to Pulse intake; everything else extracts a
  // company profile as before. Deterministic string routing, never a classifier.
  const { data: ready } = await db
    .from("inbound_messages")
    .select("id, mailbox:mailboxes(purpose)")
    .eq("status", "parsed")
    .order("received_at", { ascending: true })
    .limit(EXTRACT_BATCH);
  for (const m of ready ?? []) {
    const purpose =
      (Array.isArray(m.mailbox) ? m.mailbox[0]?.purpose : m.mailbox?.purpose) ?? "deals";
    try {
      if (purpose === "updates") {
        await ingestPulseUpdate(m.id);
      } else {
        await extractCompanyProfile(m.id);
      }
      result.extracted++;
    } catch (e) {
      await db
        .from("inbound_messages")
        .update({ status: "failed", error: e instanceof Error ? e.message : String(e) })
        .eq("id", m.id);
      console.error(`[cron] extraction failed for ${m.id}:`, e);
    }
  }

  // Stage 4 — thesis-fit score convergence sweep (DB-only, bounded): backfill
  // open deals with no score row + re-queue scores whose content fingerprints
  // drifted. The dd cron tick drains the queue; this sweep only marks work.
  try {
    await sweepDealScores();
  } catch (e) {
    console.error("[cron] score sweep failed:", e);
  }

  return result;
}

function hostFromEmail(email: string | null): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  return at >= 0 ? email.slice(at + 1) : null;
}

// Title-cased label from a hostname (techslayers.ca -> "Techslayers"). A display
// fallback for the company name when extraction couldn't ground one — grounded in
// the sender/URL, not invented.
function nameFromDomain(host: string | null): string | null {
  if (!host) return null;
  const base = host.replace(/^www\./, "").split(".")[0];
  if (!base || base.length < 2) return null;
  return base.charAt(0).toUpperCase() + base.slice(1);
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

// Stage 3 body: gather sources (deck markdown + email + website/web via the
// bounded agent) -> grounded extraction -> reconcile -> persist as a draft
// company_profile suggestion. Idempotent (skips if a profile already exists).
export async function extractCompanyProfile(messageId: string): Promise<void> {
  const db = createServiceClient();
  const { data: msg, error } = await db
    .from("inbound_messages")
    .select(
      "id, user_id, fund_id, subject, body_text, body_html, message_id, from_email, forwarding_chain, source",
    )
    .eq("id", messageId)
    .single();
  if (error || !msg) throw error ?? new Error(`message ${messageId} not found`);

  const { data: existing } = await db
    .from("company_profiles")
    .select("id")
    .eq("message_id", messageId)
    .maybeSingle();
  if (existing) {
    await db
      .from("inbound_messages")
      .update({ status: "extracted", processed_at: new Date().toISOString() })
      .eq("id", messageId);
    return;
  }

  const { data: atts } = await db
    .from("inbound_attachments")
    .select("filename, markdown")
    .eq("message_id", messageId)
    .eq("kind", "deck")
    .eq("parse_status", "parsed");
  const deckBlocks: SourceBlock[] = (atts ?? [])
    .filter((a) => a.markdown?.trim())
    .map((a, i) => ({
      source: "deck",
      ref: a.filename ?? `deck-${i + 1}`,
      text: a.markdown as string,
    }));

  const bodyText = msg.body_text?.trim() ? msg.body_text : stripHtmlBasic(msg.body_html ?? "");
  // The subject line is sender-authored and usually names the company outright
  // ("Revolut - a single account for spending abroad"), so it belongs in the
  // grounded sources rather than being dropped. It goes through the same
  // verifier as the body, so an injected subject is tainted like any other span.
  const emailText = [
    msg.subject?.trim() ? `Subject: ${msg.subject.trim()}` : null,
    bodyText.trim() || null,
  ]
    .filter(Boolean)
    .join("\n\n");
  const emailBlock: SourceBlock | null = emailText
    ? { source: "email", ref: msg.message_id ?? messageId, text: emailText.slice(0, 20_000) }
    : null;

  const { cells, toolLog } = await runExtractionAgent({ emailBlock, deckBlocks, bodyText });
  const recon = reconcileProfile(cells, EXTRACTION_MODEL, new Date().toISOString());
  const companyName =
    recon.company_name ?? nameFromDomain(recon.domain ?? hostFromEmail(msg.from_email));

  const { error: insErr } = await db.from("company_profiles").insert({
    message_id: messageId,
    user_id: msg.user_id,
    fund_id: msg.fund_id,
    source: msg.source,
    company_name: companyName,
    website: recon.website,
    domain: recon.domain,
    elevator_pitch: recon.elevator_pitch,
    industry: recon.industry,
    business_model: recon.business_model,
    stage: recon.stage,
    location: recon.location,
    people: recon.people as unknown as Json,
    forwarding_chain: msg.forwarding_chain ?? [],
    fields: recon.fields as unknown as Json,
    extraction: { ...recon.extraction, toolLog } as unknown as Json,
    status: "extracted",
  });
  // A concurrent run (two overlapping cron ticks, or a cron tick racing the
  // inline intake path) can extract the same message at once. The partial unique
  // index on company_profiles(message_id) turns the loser's insert into a 23505;
  // treat that as "already extracted" — the row exists — instead of failing the
  // message. Any other error is real and propagates.
  if (insErr && insErr.code !== "23505") throw insErr;

  await db
    .from("inbound_messages")
    .update({ status: "extracted", processed_at: new Date().toISOString() })
    .eq("id", messageId);

  // Queue the thesis-fit score (idempotent; silently skipped when the scope has
  // no usable thesis). The score cron drains it within a minute; the sweep is
  // the backstop if this enqueue is ever missed.
  try {
    const { data: prof } = await db
      .from("company_profiles")
      .select("id")
      .eq("message_id", messageId)
      .maybeSingle();
    if (prof) await ensureScoreQueued(db, prof.id);
  } catch (e) {
    console.error(`[inbound] score enqueue failed for message ${messageId}:`, e);
  }
}

// Inline intake processing for manually-added and API/website submissions (no
// email fetch needed): parse any queued deck via LlamaParse, polling within the
// request (bounded ~60s — agentic parse is usually far faster), then extract.
// Used where the caller wants an immediate result; the cron is the backstop if a
// parse runs long.
export async function processIntakeNow(messageId: string): Promise<void> {
  const db = createServiceClient();
  const { data: decks } = await db
    .from("inbound_attachments")
    .select("id")
    .eq("message_id", messageId)
    .eq("kind", "deck")
    .eq("parse_status", "queued");

  for (const d of decks ?? []) {
    try {
      await startDeckParse(d.id);
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        await pollDeckParse(d.id);
        const { data: a } = await db
          .from("inbound_attachments")
          .select("parse_status")
          .eq("id", d.id)
          .single();
        if (a?.parse_status !== "parsing") break;
      }
    } catch (e) {
      console.error(`[intake] inline deck parse failed for ${d.id}:`, e);
      await db
        .from("inbound_attachments")
        .update({ parse_status: "failed", error: e instanceof Error ? e.message : String(e) })
        .eq("id", d.id);
    }
  }

  // If a deck is still parsing past the inline budget (agentic parses can exceed
  // ~60s), do NOT advance: leave the message in "fetched" so the cron's stage
  // machine (poll -> promote to "parsed" -> extract) finishes it once the parse
  // lands, folding the late deck's markdown into the profile. Mirror the cron's
  // pending definition exactly — only queued/parsing block; a failed deck does not.
  const { count: pending } = await db
    .from("inbound_attachments")
    .select("id", { count: "exact", head: true })
    .eq("message_id", messageId)
    .eq("kind", "deck")
    .in("parse_status", ["queued", "parsing"]);
  if ((pending ?? 0) > 0) return;

  await db.from("inbound_messages").update({ status: "parsed" }).eq("id", messageId);
  // This runs inside after() on the inline path, where a thrown error would vanish
  // silently and leave the message stranded at "parsed" with no profile. Mark it
  // failed (cron-visible, re-runnable) and log loudly instead.
  try {
    await extractCompanyProfile(messageId);
  } catch (e) {
    console.error(`[intake] inline extraction failed for message ${messageId}:`, e);
    await db
      .from("inbound_messages")
      .update({
        status: "failed",
        error: e instanceof Error ? e.message : String(e),
      })
      .eq("id", messageId);
  }
}
