import { advanceInbound } from "@/lib/inbound/actions";

// Vercel Cron hits this on a schedule (see vercel.json). It also accepts a manual
// trigger with the same bearer secret. Excluded from the auth proxy; guarded by
// CRON_SECRET (Vercel sends `Authorization: Bearer $CRON_SECRET` automatically).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  return req.headers.get("authorization") === `Bearer ${secret}`;
}

async function run(req: Request): Promise<Response> {
  if (!authorized(req)) return new Response("unauthorized", { status: 401 });
  try {
    const result = await advanceInbound();
    return Response.json({ ok: true, ...result });
  } catch (e) {
    console.error("[cron] advanceInbound failed:", e);
    return Response.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}

export const GET = run;
export const POST = run;
