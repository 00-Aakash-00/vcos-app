// Live RLS probe for the Quarter Close schema against the linked project:
// the owner sees every qc_* row through the scope-helper chain, a stranger
// sees nothing, anonymous sees nothing, and clients cannot write anywhere
// (no insert/update/delete policies exist — service-role only). Creates two
// throwaway auth users and one probe vehicle; self-cleaning.
// Run: `pnpm dlx tsx scripts/quarter-rls-probe.mts`.
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { createClient } = await import("@supabase/supabase-js");
const { createServiceClient } = await import("../src/lib/supabase/service.ts");

let pass = 0;
let fail = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const db = createServiceClient();

const stamp = Date.now();
const password = `Probe-${stamp}-pw!`;
const mkUser = async (tag: string) => {
  const { data, error } = await db.auth.admin.createUser({
    email: `qc-rls-probe-${tag}-${stamp}@vcosai.com`,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw new Error(`createUser ${tag}: ${error?.message}`);
  return data.user;
};
const owner = await mkUser("owner");
const stranger = await mkUser("stranger");

const signedClient = async (email: string) => {
  const c = createClient(url, publishable, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`signIn ${email}: ${error.message}`);
  return c;
};

try {
  // ---- seed one probe vehicle with a row in every qc_* table (service) ----
  const { data: fund, error: fundErr } = await db
    .from("qc_funds")
    .insert({
      user_id: owner.id,
      name: "RLS Probe Fund I, L.P.",
      first_close_date: "2024-01-15",
      vintage_year: 2024,
    })
    .select("id")
    .single();
  if (!fund) throw new Error(`fund insert failed: ${fundErr?.message}`);

  const { data: lp } = await db
    .from("qc_lps")
    .insert({ qc_fund_id: fund.id, name: "Probe Endowment", committed_usd: 1000000 })
    .select("id")
    .single();
  if (!lp) throw new Error("lp insert failed");

  await db.from("qc_lp_flows").insert({
    lp_id: lp.id,
    kind: "call",
    amount_usd: 250000,
    flow_date: "2024-02-01",
    call_number: 1,
  });

  const { data: position } = await db
    .from("qc_positions")
    .insert({ qc_fund_id: fund.id, name: "Probe Robotics", security: "Series A Preferred" })
    .select("id")
    .single();
  if (!position) throw new Error("position insert failed");

  await db.from("qc_position_events").insert({
    position_id: position.id,
    kind: "investment",
    amount_usd: 200000,
    event_date: "2024-03-01",
  });
  await db.from("qc_marks").insert({
    position_id: position.id,
    period_end: "2024-12-31",
    value_usd: 300000,
    entered_by: owner.id,
  });

  const { data: doc } = await db
    .from("qc_documents")
    .insert({
      qc_fund_id: fund.id,
      kind: "lpa",
      content_fingerprint: `probe-${stamp}`,
      parse_status: "parsed",
      markdown: "Section 6.1. Management Fee. Two percent (2.0%) per annum.",
    })
    .select("id")
    .single();
  if (!doc) throw new Error("document insert failed");

  await db.from("qc_terms").insert({
    qc_fund_id: fund.id,
    term_key: "management_fee_rate",
    source_document_id: doc.id,
    cell: { value: "2.0% committed", status: "found", evidence: "Two percent (2.0%) per annum." },
    normalized: { pct: 2, basis: "committed" },
  });
  await db.from("qc_statement_lines").insert({
    document_id: doc.id,
    lp_id: lp.id,
    lp_name_raw: "Probe Endowment",
    period_end: "2024-12-31",
    field: "contributions",
    value_usd: 250000,
    evidence: "Probe Endowment | Contributions | $250,000.00",
    grounded: true,
  });

  const { data: run } = await db
    .from("qc_runs")
    .insert({ qc_fund_id: fund.id, kind: "assemble", period_end: "2024-12-31" })
    .select("id")
    .single();
  if (!run) throw new Error("run insert failed");

  await db.from("qc_run_steps").insert({ run_id: run.id, step: "math", title: "Fund arithmetic" });
  await db.from("qc_discrepancies").insert({
    run_id: run.id,
    lp_id: lp.id,
    code: "fee_mismatch",
    computed_usd: 5000,
    statement_usd: 4000,
    delta_usd: 1000,
  });
  await db.from("qc_tear_sheets").insert({ run_id: run.id, position_id: position.id });
  await db.from("qc_letters").insert({ run_id: run.id, draft_markdown: "Dear partners," });

  const TABLES = [
    "qc_funds",
    "qc_lps",
    "qc_lp_flows",
    "qc_positions",
    "qc_position_events",
    "qc_marks",
    "qc_terms",
    "qc_documents",
    "qc_statement_lines",
    "qc_runs",
    "qc_run_steps",
    "qc_discrepancies",
    "qc_tear_sheets",
    "qc_letters",
  ] as const;

  // ---- owner sees the full chain ----
  const asOwner = await signedClient(owner.email ?? "");
  for (const t of TABLES) {
    const { data, error } = await asOwner.from(t).select("*");
    ok_(
      `owner sees ${t}`,
      !error && (data ?? []).length >= 1,
      error?.message ?? `rows=${data?.length}`,
    );
  }

  // ---- stranger sees nothing ----
  const asStranger = await signedClient(stranger.email ?? "");
  for (const t of TABLES) {
    const { data, error } = await asStranger.from(t).select("*");
    ok_(
      `stranger sees zero ${t}`,
      !error && (data ?? []).length === 0,
      error?.message ?? `rows=${data?.length}`,
    );
  }

  // ---- anonymous sees nothing ----
  const anon = createClient(url, publishable, { auth: { persistSession: false } });
  const { data: anonRows, error: anonErr } = await anon.from("qc_funds").select("id");
  ok_(
    "anonymous sees zero qc_funds",
    !anonErr && (anonRows ?? []).length === 0,
    anonErr?.message ?? "",
  );

  // ---- no client write path anywhere (not even the owner) ----
  const { error: insErr } = await asOwner
    .from("qc_funds")
    .insert({ user_id: owner.id, name: "Client Write Attempt", first_close_date: "2024-01-01" });
  ok_("owner INSERT into qc_funds is refused", insErr !== null, "insert unexpectedly succeeded");

  const { data: updRows, error: updErr } = await asOwner
    .from("qc_terms")
    .update({ status: "confirmed" })
    .eq("qc_fund_id", fund.id)
    .select("id");
  ok_(
    "owner UPDATE on qc_terms affects zero rows",
    updErr !== null || (updRows ?? []).length === 0,
    `updated=${updRows?.length}`,
  );

  const { data: delRows, error: delErr } = await asOwner
    .from("qc_marks")
    .delete()
    .eq("position_id", position.id)
    .select("id");
  ok_(
    "owner DELETE on qc_marks affects zero rows",
    delErr !== null || (delRows ?? []).length === 0,
    `deleted=${delRows?.length}`,
  );
} finally {
  await db.from("qc_funds").delete().eq("name", "RLS Probe Fund I, L.P.");
  await db.auth.admin.deleteUser(owner.id);
  await db.auth.admin.deleteUser(stranger.id);
}

const { data: leftovers } = await db
  .from("qc_funds")
  .select("id")
  .eq("name", "RLS Probe Fund I, L.P.");
ok_("cleanup left no probe rows", (leftovers ?? []).length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
