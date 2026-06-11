import { after } from "next/server";
import { recomputePulseCompany } from "@/lib/pulse/compute";
import { claimAndExtract, processPendingPulse } from "@/lib/pulse/orchestrate";

// Pulse worker + cron safety-net (the /api/cron/dd contract). Excluded from
// the auth proxy (api/cron/*), guarded by CRON_SECRET. Two modes:
//   GET  — Vercel Cron tick: parses, fenced extraction claims, recomputes,
//          Monday-brief enqueue.
//   POST { updateId } — immediate extraction kick (assignment, re-try).
//   POST { pulseCompanyId } — immediate recompute kick (a confirm changed the
//          ledger). Long work runs in after() with this route's full budget.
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
    const tick = await processPendingPulse();
    return Response.json({ ok: true, ...tick });
  } catch (e) {
    console.error("[cron/pulse] failed:", e);
    return Response.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}

export async function POST(req: Request): Promise<Response> {
  if (!authorized(req)) return new Response("unauthorized", { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    updateId?: string;
    pulseCompanyId?: string;
  };
  if (body.pulseCompanyId) {
    const companyId = body.pulseCompanyId;
    after(() =>
      recomputePulseCompany(companyId).catch((e) =>
        console.error("[cron/pulse] recompute kick failed:", e),
      ),
    );
    return Response.json({ ok: true, accepted: companyId }, { status: 202 });
  }
  if (body.updateId) {
    const updateId = body.updateId;
    after(() =>
      claimAndExtract(updateId).catch((e) =>
        console.error("[cron/pulse] extraction kick failed:", e),
      ),
    );
    return Response.json({ ok: true, accepted: updateId }, { status: 202 });
  }
  return Response.json(
    { ok: false, error: "updateId or pulseCompanyId required" },
    { status: 400 },
  );
}
