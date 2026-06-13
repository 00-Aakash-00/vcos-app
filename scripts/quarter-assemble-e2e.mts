// End-to-end integration test of the assemble pipeline (Steps 7-9) against
// the LIVE project: seed the Meridian golden fund (vehicle, LPs, flows,
// positions, events, marks) with a CONFIRMED register, run the assemble
// orchestrator directly, and verify it produces a succeeded run with the
// computed math, reconciliation discrepancies, per-position tear sheets, and
// a drafted letter. Self-cleaning. Run: `pnpm dlx tsx scripts/quarter-assemble-e2e.mts`.
import { readFileSync } from "node:fs";
import { join } from "node:path";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { createServiceClient } = await import("../src/lib/supabase/service.ts");
const { runQuarterRun } = await import("../src/lib/quarter/orchestrate.ts");

let pass = 0;
let fail = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

const parseCsv = (line: string): string[] => {
  const cells: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      cells.push(cur);
      cur = "";
    } else cur += ch;
  }
  cells.push(cur);
  return cells;
};

const root = "fixtures/quarter/fund/01-meridian";
const fund = JSON.parse(readFileSync(join(root, "fund.json"), "utf8"));
const lps = JSON.parse(readFileSync(join(root, "lps.json"), "utf8"));
const positions = JSON.parse(readFileSync(join(root, "positions.json"), "utf8"));
const marks = JSON.parse(readFileSync(join(root, "marks.json"), "utf8"));
const flowsCsv = readFileSync(join(root, "flows.csv"), "utf8").trim().split("\n");
const fh = parseCsv(flowsCsv[0]);
const fcol = (n: string) => fh.indexOf(n);

const db = createServiceClient();
const { data: user } = await db
  .from("profiles")
  .select("id")
  .order("created_at", { ascending: true })
  .limit(1)
  .single();
if (!user) throw new Error("no profile to scope the seed to");

const PERIOD = "2026-03-31";
const t = fund.terms;

const { data: vehicle } = await db
  .from("qc_funds")
  .insert({
    user_id: user.id,
    name: "E2E Meridian Ventures Fund II, L.P.",
    first_close_date: fund.first_close_date,
    investment_period_end: fund.investment_period_end,
    vintage_year: 2021,
    gp_entity_name: fund.generalPartner,
    admin_name: "Caldwell Fund Services LLC",
  })
  .select("id")
  .single();
if (!vehicle) throw new Error("vehicle insert failed");

try {
  // Confirmed register (the partner-confirmed terms the math reads).
  const confirmedTerms = [
    { term_key: "management_fee_rate", normalized: { pct: t.mgmtFeePct, basis: t.basis } },
    {
      term_key: "management_fee_step_down",
      normalized: {
        schedule: [{ from: "investment_period_end", pct: t.stepDown.pct, basis: t.stepDown.basis }],
      },
    },
    { term_key: "carried_interest_rate", normalized: { pct: t.carryPct } },
    {
      term_key: "preferred_return_hurdle",
      normalized: { pct: t.hurdlePct, compounding: t.compounding },
    },
    { term_key: "waterfall_type", normalized: { kind: t.waterfall } },
    {
      term_key: "recycling",
      normalized: { permitted: true, capPctOfCommitments: t.recyclingCapPct, windowYears: null },
    },
    { term_key: "investment_period", normalized: { years: 3.5, extensions: null } },
  ];
  for (const ct of confirmedTerms) {
    const { error } = await db.from("qc_terms").insert({
      qc_fund_id: vehicle.id,
      term_key: ct.term_key,
      cell: {
        value: ct.normalized,
        status: "found",
        confidence: 1,
        evidence: "seeded",
        sourceRef: "e2e",
      },
      normalized: ct.normalized,
      severity: "ok",
      status: "confirmed",
      confirmed_by: user.id,
      confirmed_at: new Date().toISOString(),
      needs_review: false,
    });
    if (error) throw new Error(`term ${ct.term_key}: ${error.message}`);
  }

  // LPs
  const lpIdByName = new Map<string, string>();
  for (const lp of lps) {
    const { data, error } = await db
      .from("qc_lps")
      .insert({
        qc_fund_id: vehicle.id,
        name: lp.name,
        kind: lp.kind === "gp_commit" ? "gp_commit" : "institution",
        committed_usd: lp.committedUsd,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error(`lp ${lp.name}: ${error?.message}`);
    lpIdByName.set(lp.name, data.id);
  }

  // Side-letter fee break (Saghalie Point Endowment 1.5%) as a confirmed lp-scoped term.
  const saghalie = lpIdByName.get("Saghalie Point Endowment");
  if (saghalie) {
    await db.from("qc_terms").insert({
      qc_fund_id: vehicle.id,
      lp_id: saghalie,
      term_key: "side_letter_fee_break",
      cell: {
        value: { mgmtPctOverride: 1.5 },
        status: "found",
        confidence: 1,
        evidence: "seeded",
        sourceRef: "e2e",
      },
      normalized: { mgmtPctOverride: 1.5, carryPctOverride: null },
      severity: "info",
      status: "confirmed",
      confirmed_by: user.id,
      confirmed_at: new Date().toISOString(),
      needs_review: false,
    });
  }

  // Flows
  const flowRows = flowsCsv.slice(1).map((line) => {
    const c = parseCsv(line);
    return {
      lp_id: lpIdByName.get(c[fcol("lp_name")]) as string,
      kind: c[fcol("kind")],
      amount_usd: Number(c[fcol("amount_usd")]),
      flow_date: c[fcol("flow_date")],
      call_number: c[fcol("call_number")] ? Number(c[fcol("call_number")]) : null,
      memo: c[fcol("memo")] || null,
      source: "imported" as const,
    };
  });
  // chunked insert
  for (let i = 0; i < flowRows.length; i += 50) {
    const { error } = await db.from("qc_lp_flows").insert(flowRows.slice(i, i + 50));
    if (error) throw new Error(`flows: ${error.message}`);
  }

  // Positions + events + marks
  for (const p of positions) {
    const { data: pos, error } = await db
      .from("qc_positions")
      .insert({ qc_fund_id: vehicle.id, name: p.name, status: p.status })
      .select("id")
      .single();
    if (error || !pos) throw new Error(`position ${p.name}: ${error?.message}`);
    for (const ev of p.events) {
      await db.from("qc_position_events").insert({
        position_id: pos.id,
        kind: ev.kind,
        amount_usd: ev.amountUsd,
        cost_relieved_usd: ev.costRelievedUsd ?? null,
        event_date: ev.date,
      });
    }
    const mark = marks.find(
      (m: { positionId: string; asOf: string; markUsd: number }) =>
        m.positionId === p.positionId && m.asOf === PERIOD,
    );
    if (mark) {
      await db.from("qc_marks").insert({
        position_id: pos.id,
        period_end: PERIOD,
        value_usd: mark.markUsd,
        entered_by: user.id,
        basis: "last round",
      });
    }
  }

  // Kick the assemble run directly (no admin statement seeded -> reconcile
  // reports "no statement"; the pack still assembles).
  const { data: run } = await db
    .from("qc_runs")
    .insert({
      qc_fund_id: vehicle.id,
      kind: "assemble",
      period_end: PERIOD,
      status: "queued",
      created_by: user.id,
    })
    .select("id")
    .single();
  if (!run) throw new Error("run insert failed");

  await runQuarterRun(run.id);

  const { data: finished } = await db
    .from("qc_runs")
    .select("status, error, report")
    .eq("id", run.id)
    .single();
  ok_(
    "assemble run succeeded",
    finished?.status === "succeeded",
    `${finished?.status}: ${finished?.error ?? ""}`,
  );

  const report = (finished?.report ?? {}) as {
    math?: {
      fund?: { tvpi?: number; nav?: number };
      perLp?: unknown[];
      checks?: { pass: boolean }[];
    };
  };
  ok_(
    "report carries the math (TVPI ~1.44, NAV ~30.5M)",
    Math.abs((report.math?.fund?.tvpi ?? 0) - 1.4448) < 0.01 &&
      Math.abs((report.math?.fund?.nav ?? 0) - 30_475_882.32) < 5,
    JSON.stringify(report.math?.fund),
  );
  ok_(
    "report perLp has 12 accounts",
    (report.math?.perLp?.length ?? 0) === 12,
    String(report.math?.perLp?.length),
  );
  ok_(
    "every math check passed",
    (report.math?.checks ?? []).every((c) => c.pass),
    JSON.stringify((report.math?.checks ?? []).filter((c) => !c.pass)),
  );

  const { data: steps } = await db.from("qc_run_steps").select("step, status").eq("run_id", run.id);
  const stepStatus = new Map((steps ?? []).map((s) => [s.step, s.status]));
  ok_("gate step succeeded", stepStatus.get("gate") === "succeeded");
  ok_("math step succeeded", stepStatus.get("math") === "succeeded");
  ok_("reconcile step succeeded", stepStatus.get("reconcile") === "succeeded");
  ok_("letter step succeeded", stepStatus.get("letter") === "succeeded");
  const tearSteps = [...stepStatus.keys()].filter((k) => k.startsWith("tear_"));
  ok_(
    "a tear-sheet step ran per active+exited position (13)",
    tearSteps.length === 13,
    String(tearSteps.length),
  );

  const { data: sheets } = await db
    .from("qc_tear_sheets")
    .select("position_id, used_template")
    .eq("run_id", run.id);
  ok_(
    "tear sheets persisted (13, all deterministic stubs since no Pulse link)",
    (sheets ?? []).length === 13 && (sheets ?? []).every((s) => s.used_template),
    String((sheets ?? []).length),
  );

  const { data: letter } = await db
    .from("qc_letters")
    .select("draft_markdown, used_template")
    .eq("run_id", run.id)
    .single();
  ok_(
    "a letter was drafted",
    !!letter?.draft_markdown && (letter.draft_markdown?.length ?? 0) > 100,
    `len=${letter?.draft_markdown?.length}`,
  );
  ok_("letter has no em dash", !letter?.draft_markdown?.includes("—"));
  // The letter cites the headline figures (NAV or TVPI from the audit map).
  ok_(
    "letter cites a headline figure",
    /30,4|1\.44|11\.6/.test(letter?.draft_markdown ?? ""),
    (letter?.draft_markdown ?? "").slice(0, 200),
  );

  // Idempotent re-run: identical inputs short-circuit to the same succeeded run.
  await runQuarterRun(run.id);
  const { data: again } = await db.from("qc_runs").select("status").eq("id", run.id).single();
  ok_("re-running a succeeded run is a no-op", again?.status === "succeeded");
} finally {
  await db.from("qc_funds").delete().eq("id", vehicle.id);
}

const { data: leftovers } = await db
  .from("qc_funds")
  .select("id")
  .eq("name", "E2E Meridian Ventures Fund II, L.P.");
ok_("cleanup left no rows", (leftovers ?? []).length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
