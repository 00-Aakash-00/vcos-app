// Live probe of the Pulse extraction fence against the linked project: two
// concurrent claims on one row (exactly one wins), stale-fence reclaim, and
// the attempt cap parking the row 'extraction_stuck'. No model calls — only
// the claim mechanics. Self-cleaning. Run: `pnpm dlx tsx scripts/pulse-fence-probe.mts`.
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { createServiceClient } = await import("../src/lib/supabase/service.ts");
const { claimExtractions } = await import("../src/lib/pulse/orchestrate.ts");

let pass = 0;
let fail = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

const db = createServiceClient();
const { data: user } = await db
  .from("profiles")
  .select("id")
  .order("created_at", { ascending: true })
  .limit(1)
  .single();
if (!user) throw new Error("no profile to scope the probe to");

const { data: company } = await db
  .from("pulse_companies")
  .insert({ user_id: user.id, name: "Fence Probe Co", status: "active" })
  .select("id")
  .single();
if (!company) throw new Error("probe company insert failed");

try {
  const { data: update } = await db
    .from("pulse_updates")
    .insert({
      pulse_company_id: company.id,
      user_id: user.id,
      source: "upload",
      subject: "Fence probe",
      body_text: "",
      content_fingerprint: `fence-probe-${company.id}`,
      status: "parsed",
    })
    .select("id")
    .single();
  if (!update) throw new Error("probe update insert failed");

  // 1. Two concurrent claims: exactly one winner.
  const [a, b] = await Promise.all([claimExtractions(db, 3), claimExtractions(db, 3)]);
  const winners = [...a, ...b].filter((id) => id === update.id);
  ok_("exactly one of two concurrent claims wins", winners.length === 1, JSON.stringify({ a, b }));

  const { data: afterClaim } = await db
    .from("pulse_updates")
    .select("status, extraction_attempt_count, started_at")
    .eq("id", update.id)
    .single();
  ok_(
    "claimed row is extracting, attempt 1",
    afterClaim?.status === "extracting" && afterClaim.extraction_attempt_count === 1,
    JSON.stringify(afterClaim),
  );

  // 2. A fresh fence is NOT reclaimable.
  const second = await claimExtractions(db, 3);
  ok_("live fence is not reclaimed", !second.includes(update.id), JSON.stringify(second));

  // 3. Stale fence (worker died): reclaim bumps the attempt counter.
  await db
    .from("pulse_updates")
    .update({ started_at: new Date(Date.now() - 11 * 60 * 1000).toISOString() })
    .eq("id", update.id);
  const reclaim = await claimExtractions(db, 3);
  ok_("stale fence is reclaimed", reclaim.includes(update.id), JSON.stringify(reclaim));
  const { data: afterReclaim } = await db
    .from("pulse_updates")
    .select("extraction_attempt_count")
    .eq("id", update.id)
    .single();
  ok_(
    "reclaim bumped the attempt counter",
    afterReclaim?.extraction_attempt_count === 2,
    JSON.stringify(afterReclaim),
  );

  // 4. The attempt cap parks the row instead of retrying forever.
  await db
    .from("pulse_updates")
    .update({
      started_at: new Date(Date.now() - 11 * 60 * 1000).toISOString(),
      extraction_attempt_count: 3,
    })
    .eq("id", update.id);
  const capped = await claimExtractions(db, 3);
  ok_("capped row is never claimed", !capped.includes(update.id), JSON.stringify(capped));
  const { data: parked } = await db
    .from("pulse_updates")
    .select("status")
    .eq("id", update.id)
    .single();
  ok_(
    "third strike parks extraction_stuck",
    parked?.status === "extraction_stuck",
    parked?.status ?? "missing",
  );
} finally {
  await db.from("pulse_companies").delete().eq("id", company.id);
}

const { data: leftovers } = await db
  .from("pulse_companies")
  .select("id")
  .eq("name", "Fence Probe Co");
ok_("cleanup left no probe rows", (leftovers ?? []).length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
