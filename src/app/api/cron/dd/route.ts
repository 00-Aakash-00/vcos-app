import { after } from "next/server";
import { processPendingChatTurns } from "@/lib/clarity/chat/run";
import { ingestPendingSites } from "@/lib/clarity/dd/ingest-site";
import {
  claimStuckParseDocs,
  processPendingDocs,
  processPendingRuns,
  runDueDiligence,
} from "@/lib/clarity/dd/orchestrate";
import { processClarityDocument } from "@/lib/clarity/documents/actions";
import { promotePendingAttachments } from "@/lib/clarity/documents/promote";
import { processPendingDealScores, runDealScore } from "@/lib/flow/score/run";

// DD run worker + cron safety-net. Excluded from the auth proxy (api/cron/*),
// guarded by CRON_SECRET. Two modes:
//   GET  — Vercel Cron tick: process queued + stuck runs.
//   POST { runId } — kick a specific run (used as an immediate start hook).
// Long DD runs execute in after() so the request returns fast and the run gets the
// handler's full maxDuration budget.
export const maxDuration = 800;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

export async function GET(req: Request): Promise<Response> {
  if (!authorized(req)) return new Response("unauthorized", { status: 401 });
  try {
    // DD runs, document understanding (enrichment + wiki), chat turns, and
    // Flow thesis-fit scores share this tick (scores are short runs; split into
    // their own cron route if contention ever shows).
    const [runs, docs, chat, scores, sites, promotions, reparse] = await Promise.all([
      processPendingRuns(),
      processPendingDocs(),
      processPendingChatTurns(),
      processPendingDealScores(),
      ingestPendingSites(),
      promotePendingAttachments(),
      claimStuckParseDocs(),
    ]);
    // Re-kick documents stuck in parsing off the response's critical path (a parse can
    // poll LlamaParse for minutes), the same way the upload action schedules it.
    for (const id of reparse) {
      after(() =>
        processClarityDocument(id).catch((e) => console.error("[cron/dd] reparse failed:", id, e)),
      );
    }
    return Response.json({
      ok: true,
      ...runs,
      ...docs,
      chatProcessed: chat.processed,
      scoresProcessed: scores.processed,
      sitesIngested: sites.ingested,
      attachmentsPromoted: promotions.promoted,
      reparsed: reparse,
    });
  } catch (e) {
    console.error("[cron/dd] failed:", e);
    return Response.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}

export async function POST(req: Request): Promise<Response> {
  if (!authorized(req)) return new Response("unauthorized", { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    runId?: string;
    scoreProfileId?: string;
  };
  // Immediate-start hook for a Flow thesis-fit score (the kick from rescore /
  // profile-edit actions). Runs here so the multi-minute score gets this
  // route's full maxDuration budget instead of a server action's.
  if (body.scoreProfileId) {
    const profileId = body.scoreProfileId;
    after(() =>
      runDealScore(profileId).catch((e) => console.error("[cron/dd] score kick failed:", e)),
    );
    return Response.json({ ok: true, accepted: profileId }, { status: 202 });
  }
  if (!body.runId) return Response.json({ ok: false, error: "runId required" }, { status: 400 });
  after(() =>
    runDueDiligence(body.runId as string).catch((e) => console.error("[cron/dd] run failed:", e)),
  );
  return Response.json({ ok: true, accepted: body.runId }, { status: 202 });
}
