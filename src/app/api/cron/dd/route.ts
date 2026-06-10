import { after } from "next/server";
import { processPendingChatTurns } from "@/lib/clarity/chat/run";
import {
  processPendingDocs,
  processPendingRuns,
  runDueDiligence,
} from "@/lib/clarity/dd/orchestrate";

// DD run worker + cron safety-net. Excluded from the auth proxy (api/cron/*),
// guarded by CRON_SECRET. Two modes:
//   GET  — Vercel Cron tick: process queued + stuck runs.
//   POST { runId } — kick a specific run (used as an immediate start hook).
// Long DD runs execute in after() so the request returns fast and the run gets the
// handler's full maxDuration budget.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 800;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

export async function GET(req: Request): Promise<Response> {
  if (!authorized(req)) return new Response("unauthorized", { status: 401 });
  try {
    // DD runs, document understanding (enrichment + wiki), and chat turns share this tick.
    const [runs, docs, chat] = await Promise.all([
      processPendingRuns(),
      processPendingDocs(),
      processPendingChatTurns(),
    ]);
    return Response.json({ ok: true, ...runs, ...docs, chatProcessed: chat.processed });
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
  const body = (await req.json().catch(() => ({}))) as { runId?: string };
  if (!body.runId) return Response.json({ ok: false, error: "runId required" }, { status: 400 });
  after(() =>
    runDueDiligence(body.runId as string).catch((e) => console.error("[cron/dd] run failed:", e)),
  );
  return Response.json({ ok: true, accepted: body.runId }, { status: 202 });
}
