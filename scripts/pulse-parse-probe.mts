// Live integration probe for the Pulse parse layer: seeds a probe company in
// the FIRST user's personal scope, uploads a real CSV to the pulse-updates
// bucket, runs advancePulseParses() against the linked project (real storage +
// E2B), and asserts: tabular parse produces exact structured cells, the
// duplicate file is 'skipped' with the prior parse reused, and updates promote
// to 'parsed'. Fully self-cleaning. Run: `pnpm dlx tsx scripts/pulse-parse-probe.mts`.
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { createServiceClient } = await import("../src/lib/supabase/service.ts");
const { advancePulseParses } = await import("../src/lib/pulse/parse.ts");
const { fileFingerprint } = await import("../src/lib/pulse/intake.ts");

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

const csv = "metric,value\nARR,1200000\nNet burn,200000\nHeadcount,14\n";
const csvBytes = Buffer.from(csv, "utf8");
const fp = fileFingerprint("probe-kpis.csv", csvBytes.length);

const { data: company } = await db
  .from("pulse_companies")
  .insert({ user_id: user.id, name: "Parse Probe Co", status: "active" })
  .select("id")
  .single();
if (!company) throw new Error("probe company insert failed");

const cleanup = async () => {
  await db.from("pulse_companies").delete().eq("id", company.id);
  await db.storage.from("pulse-updates").remove([`user/${user.id}/${company.id}/probe-kpis.csv`]);
};

try {
  const path = `user/${user.id}/${company.id}/probe-kpis.csv`;
  const up = await db.storage
    .from("pulse-updates")
    .upload(path, csvBytes, { contentType: "text/csv", upsert: true });
  if (up.error) throw up.error;

  const mkUpdate = async (n: number) => {
    const { data: u } = await db
      .from("pulse_updates")
      .insert({
        pulse_company_id: company.id,
        user_id: user.id,
        source: "upload",
        subject: `Probe update ${n}`,
        body_text: "",
        content_fingerprint: `probe-${n}-${fp}`,
        status: "parsing",
      })
      .select("id")
      .single();
    if (!u) throw new Error("probe update insert failed");
    const { error } = await db.from("pulse_update_files").insert({
      update_id: u.id,
      filename: "probe-kpis.csv",
      content_type: "text/csv",
      content_length: csvBytes.length,
      storage_path: path,
      bucket: "pulse-updates",
      content_fingerprint: fp,
      parse_status: "queued",
    });
    if (error) throw error;
    return u.id;
  };

  // Round 1: real E2B tabular parse.
  const u1 = await mkUpdate(1);
  const r1 = await advancePulseParses();
  ok_("round 1 parsed one file", r1.parsed === 1, JSON.stringify(r1));

  const { data: f1 } = await db
    .from("pulse_update_files")
    .select("parse_status, markdown, structured")
    .eq("update_id", u1)
    .single();
  ok_("file 1 status parsed", f1?.parse_status === "parsed", f1?.parse_status ?? "missing");
  const sheets = (f1?.structured as { sheets?: { rows?: unknown[][] }[] })?.sheets ?? [];
  const flat = JSON.stringify(sheets);
  ok_("structured cells carry exact ARR value", flat.includes("1200000"), flat.slice(0, 200));
  ok_("markdown rendered", (f1?.markdown ?? "").includes("ARR"), (f1?.markdown ?? "").slice(0, 80));

  const { data: u1row } = await db.from("pulse_updates").select("status").eq("id", u1).single();
  ok_("update 1 promoted to parsed", u1row?.status === "parsed", u1row?.status ?? "missing");

  // Round 2: same bytes for the same company -> reuse, no second E2B run.
  const u2 = await mkUpdate(2);
  const r2 = await advancePulseParses();
  ok_("round 2 skipped the duplicate", r2.skipped === 1 && r2.parsed === 0, JSON.stringify(r2));

  const { data: f2 } = await db
    .from("pulse_update_files")
    .select("parse_status, markdown, structured")
    .eq("update_id", u2)
    .single();
  ok_("file 2 status skipped", f2?.parse_status === "skipped", f2?.parse_status ?? "missing");
  ok_(
    "file 2 reused the prior parse",
    (f2?.markdown ?? "") === (f1?.markdown ?? "x") && !!f2?.structured,
    "content mismatch",
  );
  const { data: u2row } = await db.from("pulse_updates").select("status").eq("id", u2).single();
  ok_("update 2 promoted to parsed", u2row?.status === "parsed", u2row?.status ?? "missing");
} finally {
  await cleanup();
}

const { data: leftovers } = await db
  .from("pulse_companies")
  .select("id")
  .eq("name", "Parse Probe Co");
ok_("cleanup left no probe rows", (leftovers ?? []).length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
