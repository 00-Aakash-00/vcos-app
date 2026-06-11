import { after } from "next/server";
import { pollTermSheetParses, processPendingTermsRuns, runTermsRun } from "@/lib/terms/orchestrate";

// Terms Studio worker + cron safety-net (the api/cron/dd pattern). Excluded from
// the auth proxy (api/cron/*), guarded by CRON_SECRET. Two modes:
//   GET  — Vercel Cron tick: poll LlamaParse jobs, process queued + stuck runs.
//   POST { runId } — kick a specific run (immediate start hook from actions).
// Long runs execute in after() so the request returns fast and the run gets the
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
    const parses = await pollTermSheetParses();
    const runs = await processPendingTermsRuns();
    return Response.json({ ok: true, ...parses, ...runs });
  } catch (e) {
    console.error("[cron/terms] failed:", e);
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
    runTermsRun(body.runId as string).catch((e) => console.error("[cron/terms] run failed:", e)),
  );
  return Response.json({ ok: true, accepted: body.runId }, { status: 202 });
}
