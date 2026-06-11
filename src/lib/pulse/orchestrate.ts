// The Pulse cron tick: parse advancement, fenced extraction claims, company
// recomputes, and Monday-brief enqueueing. Every stage is independently
// retriable and over-fire safe (the dd/orchestrate.ts doctrine): claims are
// UPDATE-returning-zero-rows fences on started_at, content fingerprints make
// duplicate work free, and the minutely cron is the correctness guarantee for
// every kick.

import { createServiceClient } from "@/lib/supabase/service";
import { processPendingBriefs } from "./brief";
import { recomputePulseCompany } from "./compute";
import { runUpdateExtraction } from "./extract";
import { advancePulseParses, type PulseParseResult } from "./parse";

type Db = ReturnType<typeof createServiceClient>;

// A claim held longer than this is presumed dead and re-claimable.
const STUCK_AFTER_MS = 10 * 60 * 1000;
// After this many claims the row stops retrying and waits for a human.
const MAX_EXTRACTION_ATTEMPTS = 3;
const EXTRACT_BATCH = 3;
const RECOMPUTE_BATCH = 10;

export interface PulseTickResult {
  parses: PulseParseResult;
  extracted: number;
  extractionStuck: number;
  recomputed: number;
  briefsEnqueued: number;
}

// ---- extraction claims ----------------------------------------------------------

interface ClaimRow {
  id: string;
  extraction_attempt_count: number;
}

// Fenced claim: only one worker wins the UPDATE; the loser's .select() returns
// zero rows. Fresh rows are 'parsed'; stale 'extracting' rows whose fence
// expired are reclaimed until the attempt cap, then parked 'extraction_stuck'.
// Exported for pulse-fence-probe.mts.
export async function claimExtractions(
  db: Db,
  limit: number,
  onParked?: () => void,
): Promise<string[]> {
  const nowIso = new Date().toISOString();
  const cutoff = new Date(Date.now() - STUCK_AFTER_MS).toISOString();
  const claimed: string[] = [];

  const { data: fresh } = await db
    .from("pulse_updates")
    .select("id, extraction_attempt_count")
    .eq("status", "parsed")
    .not("pulse_company_id", "is", null)
    .order("created_at", { ascending: true })
    .limit(limit);
  const { data: stale } = await db
    .from("pulse_updates")
    .select("id, extraction_attempt_count")
    .eq("status", "extracting")
    .lt("started_at", cutoff)
    .limit(limit);

  for (const row of [...((fresh ?? []) as ClaimRow[]), ...((stale ?? []) as ClaimRow[])]) {
    if (claimed.length >= limit) break;
    if (row.extraction_attempt_count >= MAX_EXTRACTION_ATTEMPTS) {
      await db
        .from("pulse_updates")
        .update({ status: "extraction_stuck", error: "extraction kept failing; needs a look" })
        .eq("id", row.id)
        .in("status", ["parsed", "extracting"]);
      onParked?.();
      continue;
    }
    const fence = db
      .from("pulse_updates")
      .update({
        status: "extracting",
        started_at: nowIso,
        extraction_attempt_count: row.extraction_attempt_count + 1,
      })
      .eq("id", row.id)
      .eq("extraction_attempt_count", row.extraction_attempt_count); // optimistic: a racer bumped it first
    const { data: won } = await fence.in("status", ["parsed", "extracting"]).select("id");
    if ((won?.length ?? 0) > 0) claimed.push(row.id);
  }
  return claimed;
}

// ---- the tick ---------------------------------------------------------------------

const isoMonday = (d = new Date()): string => {
  const day = d.getUTCDay() || 7; // Sunday -> 7
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - (day - 1));
  return monday.toISOString().slice(0, 10);
};

// One scope-brief row per ISO Monday for every scope with an active company;
// the partial unique indexes are the idempotency guarantee.
async function enqueueMondayBriefs(db: Db): Promise<number> {
  const weekOf = isoMonday();
  const { data: companies } = await db
    .from("pulse_companies")
    .select("user_id, fund_id")
    .eq("status", "active");
  const scopes = new Map<string, { user_id: string | null; fund_id: string | null }>();
  for (const c of companies ?? []) {
    scopes.set(`${c.user_id ?? ""}|${c.fund_id ?? ""}`, { user_id: c.user_id, fund_id: c.fund_id });
  }
  let enqueued = 0;
  for (const scope of scopes.values()) {
    const { error } = await db.from("pulse_briefs").insert({
      user_id: scope.user_id,
      fund_id: scope.fund_id,
      week_of: weekOf,
      status: "queued",
    });
    if (!error) enqueued++;
    else if (error.code !== "23505") {
      console.error("[pulse/orchestrate] brief enqueue failed:", error);
    }
  }
  return enqueued;
}

export async function processPendingPulse(): Promise<PulseTickResult> {
  const db = createServiceClient();
  const result: PulseTickResult = {
    parses: { started: 0, polled: 0, parsed: 0, skipped: 0, failed: 0 },
    extracted: 0,
    extractionStuck: 0,
    recomputed: 0,
    briefsEnqueued: 0,
  };

  // 1. Parse advancement (LlamaParse polling, E2B tabular, dedup-skips).
  try {
    result.parses = await advancePulseParses();
  } catch (e) {
    console.error("[pulse/orchestrate] parse advancement failed:", e);
  }

  // 2. Extraction: claim + run, bounded per tick.
  const claimedIds = await claimExtractions(db, EXTRACT_BATCH, () => {
    result.extractionStuck++;
  });
  const touchedCompanies = new Set<string>();
  for (const id of claimedIds) {
    try {
      const counts = await runUpdateExtraction(id);
      result.extracted++;
      if (counts.autoEntered > 0) {
        const { data: u } = await db
          .from("pulse_updates")
          .select("pulse_company_id")
          .eq("id", id)
          .single();
        if (u?.pulse_company_id) touchedCompanies.add(u.pulse_company_id);
      }
    } catch (e) {
      // Leave the row 'extracting': the fence expiry retries it; the attempt
      // cap parks it. Record the error for the timeline.
      console.error(`[pulse/orchestrate] extraction failed for ${id}:`, e);
      await db
        .from("pulse_updates")
        .update({ error: e instanceof Error ? e.message.slice(0, 500) : String(e) })
        .eq("id", id);
    }
  }

  // 3. Recompute: companies whose ledger just moved, then a rotation sweep so
  //    time-based flags (missed cycles, backlog) re-evaluate for everyone.
  const { data: staleStates } = await db
    .from("pulse_companies")
    .select("id, pulse_company_state(updated_at)")
    .eq("status", "active")
    .order("updated_at", { ascending: true })
    .limit(RECOMPUTE_BATCH);
  const sweep = (staleStates ?? []).map((c) => c.id);
  for (const companyId of new Set([...touchedCompanies, ...sweep])) {
    try {
      await recomputePulseCompany(companyId);
      result.recomputed++;
    } catch (e) {
      console.error(`[pulse/orchestrate] recompute failed for ${companyId}:`, e);
    }
  }

  // 4. Monday briefs: enqueue this week's rows, then drain heat lists + pages.
  try {
    result.briefsEnqueued = await enqueueMondayBriefs(db);
    await processPendingBriefs();
  } catch (e) {
    console.error("[pulse/orchestrate] brief processing failed:", e);
  }

  return result;
}

// Claim-aware single-update extraction (the POST kick path): the same fence
// the tick uses, so a kick racing the cron loses cleanly instead of running
// the model twice.
export async function claimAndExtract(updateId: string): Promise<boolean> {
  const db = createServiceClient();
  const { data: row } = await db
    .from("pulse_updates")
    .select("id, status, started_at, extraction_attempt_count, pulse_company_id")
    .eq("id", updateId)
    .maybeSingle();
  if (!row?.pulse_company_id) return false;
  const stale =
    row.status === "extracting" &&
    (!row.started_at || Date.now() - new Date(row.started_at).getTime() > STUCK_AFTER_MS);
  if (row.status !== "parsed" && !stale) return false;
  if (row.extraction_attempt_count >= MAX_EXTRACTION_ATTEMPTS) return false;

  const { data: won } = await db
    .from("pulse_updates")
    .update({
      status: "extracting",
      started_at: new Date().toISOString(),
      extraction_attempt_count: row.extraction_attempt_count + 1,
    })
    .eq("id", updateId)
    .eq("extraction_attempt_count", row.extraction_attempt_count)
    .in("status", ["parsed", "extracting"])
    .select("id");
  if ((won?.length ?? 0) === 0) return false;

  try {
    const counts = await runUpdateExtraction(updateId);
    if (counts.autoEntered > 0 && row.pulse_company_id) {
      await recomputePulseCompany(row.pulse_company_id).catch((e) =>
        console.error("[pulse/orchestrate] post-extract recompute failed:", e),
      );
    }
    return true;
  } catch (e) {
    console.error(`[pulse/orchestrate] kicked extraction failed for ${updateId}:`, e);
    await db
      .from("pulse_updates")
      .update({ error: e instanceof Error ? e.message.slice(0, 500) : String(e) })
      .eq("id", updateId);
    return false;
  }
}

// ---- immediate-start kicks ----------------------------------------------------------

// Hand long work to the cron route's maxDuration budget (a server action's
// after() may be killed on Vercel). Fire-and-forget; the minutely drain is the
// guarantee either way.
export async function kickPulseWork(body: {
  updateId?: string;
  pulseCompanyId?: string;
}): Promise<void> {
  const base = process.env.NEXT_PUBLIC_SITE_URL;
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) return;
  try {
    await fetch(`${base}/api/cron/pulse`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
      body: JSON.stringify(body),
    });
  } catch (e) {
    console.error("[pulse/orchestrate] kick failed (cron will drain):", e);
  }
}
