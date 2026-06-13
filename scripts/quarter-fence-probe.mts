// Live DB probe of the Quarter Close run fence (no model, no E2B): two
// concurrent claims on one queued run yield exactly one winner, a fresh fence
// is not reclaimable, a stale fence is reclaimed with the attempt counter
// bumped, the attempt cap parks a run, and an identical-input assemble
// short-circuits to one run via the active-run unique index. Self-cleaning.
// Run: `pnpm dlx tsx scripts/quarter-fence-probe.mts`.
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { createServiceClient } = await import("../src/lib/supabase/service.ts");

let pass = 0;
let fail = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

const db = createServiceClient();
const STUCK_AFTER_MS = 10 * 60 * 1000;

// Inline the orchestrator's claim semantics (the probe tests the SQL fence,
// not the pipeline body).
async function claim(runId: string): Promise<boolean> {
  const { data: run } = await db.from("qc_runs").select("attempt_count").eq("id", runId).single();
  if (!run) return false;
  const claimStamp = new Date().toISOString();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();
  const { data: claimed } = await db
    .from("qc_runs")
    .update({ status: "running", started_at: claimStamp, attempt_count: run.attempt_count + 1 })
    .eq("id", runId)
    .or(
      `status.in.(queued,failed),and(status.eq.running,started_at.lt."${stuckBefore}"),and(status.eq.running,started_at.is.null)`,
    )
    .select("id");
  return (claimed?.length ?? 0) > 0;
}

const { data: user } = await db
  .from("profiles")
  .select("id")
  .order("created_at", { ascending: true })
  .limit(1)
  .single();
if (!user) throw new Error("no profile to scope the probe to");

const { data: fund } = await db
  .from("qc_funds")
  .insert({ user_id: user.id, name: "Fence Probe Fund I, L.P.", first_close_date: "2024-01-01" })
  .select("id")
  .single();
if (!fund) throw new Error("probe fund insert failed");

try {
  const { data: run } = await db
    .from("qc_runs")
    .insert({ qc_fund_id: fund.id, kind: "assemble", period_end: "2024-12-31", status: "queued" })
    .select("id")
    .single();
  if (!run) throw new Error("probe run insert failed");

  // 1. active-run unique index: a second queued assemble for the same quarter is refused.
  const { error: dupErr } = await db
    .from("qc_runs")
    .insert({ qc_fund_id: fund.id, kind: "assemble", period_end: "2024-12-31", status: "queued" });
  ok_(
    "duplicate active assemble run is refused (23505)",
    dupErr?.code === "23505",
    JSON.stringify(dupErr),
  );

  // 2. two concurrent claims, exactly one winner.
  const [a, b] = await Promise.all([claim(run.id), claim(run.id)]);
  ok_(
    "exactly one of two concurrent claims wins",
    (a ? 1 : 0) + (b ? 1 : 0) === 1,
    `a=${a} b=${b}`,
  );
  const { data: afterClaim } = await db
    .from("qc_runs")
    .select("status, attempt_count")
    .eq("id", run.id)
    .single();
  ok_(
    "claimed run is running, attempt 1",
    afterClaim?.status === "running" && afterClaim.attempt_count === 1,
    JSON.stringify(afterClaim),
  );

  // 3. fresh fence is not reclaimable.
  ok_("live fence is not reclaimed", !(await claim(run.id)));

  // 4. stale fence is reclaimed and bumps the counter.
  await db
    .from("qc_runs")
    .update({ started_at: new Date(Date.now() - 11 * 60 * 1000).toISOString() })
    .eq("id", run.id);
  ok_("stale fence is reclaimed", await claim(run.id));
  const { data: afterReclaim } = await db
    .from("qc_runs")
    .select("attempt_count")
    .eq("id", run.id)
    .single();
  ok_(
    "reclaim bumped the attempt counter",
    afterReclaim?.attempt_count === 2,
    JSON.stringify(afterReclaim),
  );

  // 5. attempt cap: the orchestrator skips a run at attempt_count >= 3 (the
  //    processPendingQuarterRuns query filters lt(3)); prove the filter.
  await db
    .from("qc_runs")
    .update({ status: "queued", started_at: null, attempt_count: 3 })
    .eq("id", run.id);
  const { data: drainable } = await db
    .from("qc_runs")
    .select("id")
    .eq("status", "queued")
    .lt("attempt_count", 3)
    .eq("id", run.id);
  ok_("capped run is excluded from the drain query", (drainable?.length ?? 0) === 0);
} finally {
  await db.from("qc_funds").delete().eq("id", fund.id);
}

const { data: leftovers } = await db
  .from("qc_funds")
  .select("id")
  .eq("name", "Fence Probe Fund I, L.P.");
ok_("cleanup left no probe rows", (leftovers ?? []).length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
