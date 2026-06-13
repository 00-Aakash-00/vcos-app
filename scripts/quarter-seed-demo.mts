// Seed a demo Quarter Close fund for manual browser QA (NOT a gate). Creates
// a confirmed test user and the Meridian golden fund in personal scope, in a
// chosen stage. Uses E2B for the deterministic math but ZERO Groq (tear sheets
// are deterministic stubs, the letter is a fixed template) so it never
// contends with the live extraction evals.
//
//   pnpm dlx tsx scripts/quarter-seed-demo.mts pre      # confirmed economics, 2 proposed govern terms, marks NOT entered, no run
//   pnpm dlx tsx scripts/quarter-seed-demo.mts post     # everything confirmed + marks + a succeeded run (tie-out)
//   pnpm dlx tsx scripts/quarter-seed-demo.mts clean     # remove the demo fund (keeps the user)
//
// Login: qc-demo@vcosai.com / QcDemo-2026-pass
import { readFileSync } from "node:fs";
import { join } from "node:path";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { createServiceClient } = await import("../src/lib/supabase/service.ts");
const { runFundMath, buildFeeWindows } = await import("../src/lib/quarter/fund-math.ts");
const { reconcile } = await import("../src/lib/quarter/reconcile.ts");

const STAGE = (process.argv[2] ?? "post") as "pre" | "post" | "realflow" | "clean";
const EMAIL = "qc-demo@vcosai.com";
const PASSWORD = "QcDemo-2026-pass";
const FUND_NAME = "Meridian Ventures Fund II, L.P.";
const PERIOD = "2026-03-31";

const db = createServiceClient();

async function ensureUser(): Promise<string> {
  // QC_SEED_HERE=1 seeds into the OLDEST profile (the logged-in dev user), so
  // the demo fund is visible in an existing browser session. Otherwise creates
  // a dedicated qc-demo user.
  if (process.env.QC_SEED_HERE) {
    const { data } = await db
      .from("profiles")
      .select("id, email")
      .order("created_at", { ascending: true })
      .limit(1)
      .single();
    if (!data) throw new Error("no profile to seed into");
    console.log(`seeding into existing profile ${data.email}`);
    return data.id;
  }
  // Find existing by listing (admin API has no get-by-email); paginate a bit.
  for (let page = 1; page <= 5; page++) {
    const { data } = await db.auth.admin.listUsers({ page, perPage: 200 });
    const hit = data.users.find((u) => u.email === EMAIL);
    if (hit) return hit.id;
    if (data.users.length < 200) break;
  }
  const { data, error } = await db.auth.admin.createUser({
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true,
  });
  if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
  return data.user.id;
}

async function removeFund(userId: string) {
  await db.from("qc_funds").delete().eq("user_id", userId).eq("name", FUND_NAME);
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

const userId = await ensureUser();
console.log(`user ${EMAIL} -> ${userId}`);

if (STAGE === "clean") {
  await removeFund(userId);
  console.log("demo fund removed");
  process.exit(0);
}

// Fresh start every seed.
await removeFund(userId);

const root = "fixtures/quarter/fund/01-meridian";
const fund = JSON.parse(readFileSync(join(root, "fund.json"), "utf8"));
const lps = JSON.parse(readFileSync(join(root, "lps.json"), "utf8"));
const positions = JSON.parse(readFileSync(join(root, "positions.json"), "utf8"));
const marks = JSON.parse(readFileSync(join(root, "marks.json"), "utf8"));
const flowsCsv = readFileSync(join(root, "flows.csv"), "utf8").trim().split("\n");
const fh = parseCsv(flowsCsv[0]);
const fcol = (n: string) => fh.indexOf(n);
const t = fund.terms;

const { data: vehicle } = await db
  .from("qc_funds")
  .insert({
    user_id: userId,
    name: FUND_NAME,
    first_close_date: fund.first_close_date,
    investment_period_end: fund.investment_period_end,
    vintage_year: 2021,
    gp_entity_name: fund.generalPartner,
    admin_name: "Caldwell Fund Services LLC",
  })
  .select("id")
  .single();
if (!vehicle) throw new Error("vehicle insert failed");
const fundId = vehicle.id;

const mkTerm = (
  key: string,
  normalized: unknown,
  status: "confirmed" | "proposed",
  lpId: string | null = null,
  severity = "ok",
  reviewReason: string | null = null,
) =>
  db.from("qc_terms").insert({
    qc_fund_id: fundId,
    lp_id: lpId,
    term_key: key,
    cell: {
      value: normalized,
      status: normalized === null ? "missing" : "found",
      confidence: 1,
      evidence: "Section reference from the Agreement.",
      sourceRef: "LPA",
    },
    normalized,
    severity,
    status,
    needs_review: status === "proposed",
    review_reason: reviewReason,
    confirmed_by: status === "confirmed" ? userId : null,
    confirmed_at: status === "confirmed" ? new Date().toISOString() : null,
  });

// Math terms always confirmed (so the math can run in post).
await mkTerm("management_fee_rate", { pct: t.mgmtFeePct, basis: t.basis }, "confirmed");
await mkTerm(
  "management_fee_step_down",
  { schedule: [{ from: "investment_period_end", pct: t.stepDown.pct, basis: t.stepDown.basis }] },
  "confirmed",
);
await mkTerm("carried_interest_rate", { pct: t.carryPct }, "confirmed");
await mkTerm(
  "preferred_return_hurdle",
  { pct: t.hurdlePct, compounding: t.compounding },
  "confirmed",
);
await mkTerm("waterfall_type", { kind: t.waterfall }, "confirmed");
await mkTerm(
  "recycling",
  { permitted: true, capPctOfCommitments: t.recyclingCapPct, windowYears: null },
  "confirmed",
);
await mkTerm(
  "investment_period",
  { years: 3.5, extensions: "two 1-year extensions with Advisory Committee consent" },
  "confirmed",
);
await mkTerm("clawback", { present: true, interim: true, escrowPct: 30 }, "confirmed", null, "ok");
await mkTerm("valuation_policy", { standard: "asc_820" }, "confirmed");

// Governance terms: proposed in `pre` (register queue demo), confirmed in `post`.
const govStatus = STAGE === "pre" ? "proposed" : "confirmed";
await mkTerm(
  "key_man_provision",
  { present: true, consequence: "suspension" },
  govStatus,
  null,
  "ok",
  "single reading found this",
);
await mkTerm(
  "no_fault_divorce",
  { thresholdPct: 75 },
  govStatus,
  null,
  "ok",
  "the readings disagreed",
);

// LPs
const lpIdByName = new Map<string, string>();
for (const lp of lps) {
  const { data } = await db
    .from("qc_lps")
    .insert({
      qc_fund_id: fundId,
      name: lp.name,
      kind: lp.kind === "gp_commit" ? "gp_commit" : "institution",
      committed_usd: lp.committedUsd,
    })
    .select("id")
    .single();
  if (data) lpIdByName.set(lp.name, data.id);
}
const saghalie = lpIdByName.get("Saghalie Point Endowment");
if (saghalie) {
  await mkTerm(
    "side_letter_fee_break",
    { mgmtPctOverride: 1.5, carryPctOverride: null },
    "confirmed",
    saghalie,
    "info",
  );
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
for (let i = 0; i < flowRows.length; i += 50)
  await db.from("qc_lp_flows").insert(flowRows.slice(i, i + 50));

// Positions + events (+ marks only in `post`)
const posIdByFixture = new Map<string, string>();
for (const p of positions) {
  const { data: pos } = await db
    .from("qc_positions")
    .insert({ qc_fund_id: fundId, name: p.name, status: p.status, security: "Preferred" })
    .select("id")
    .single();
  if (!pos) continue;
  posIdByFixture.set(p.positionId, pos.id);
  for (const ev of p.events) {
    await db.from("qc_position_events").insert({
      position_id: pos.id,
      kind: ev.kind,
      amount_usd: ev.amountUsd,
      cost_relieved_usd: ev.costRelievedUsd ?? null,
      event_date: ev.date,
    });
  }
  if (STAGE !== "pre") {
    const mk = marks.find(
      (m: { positionId: string; asOf: string; markUsd: number }) =>
        m.positionId === p.positionId && m.asOf === PERIOD,
    );
    if (mk) {
      await db.from("qc_marks").insert({
        position_id: pos.id,
        period_end: PERIOD,
        value_usd: mk.markUsd,
        entered_by: userId,
        basis: "last round price",
      });
    }
  }
}

if (STAGE === "pre") {
  console.log(
    `SEEDED (pre): ${FUND_NAME} in personal scope. 2 governance terms in the register queue; marks NOT entered; assemble blocked on marks. Visit /vista, /vista/register, /vista/lps, /vista/2026-q1.`,
  );
  process.exit(0);
}

// ----- realflow: a confirmed, marked fund ready for a LIVE assemble. Links one
// position to a Pulse company with confirmed ledger data (so its tear sheet
// runs the real LLM), seeds a grounded admin statement with planted deltas
// (so reconciliation fires), and seeds NO run. Trigger the assemble in the UI.
if (STAGE === "realflow") {
  const lumenQcId = posIdByFixture.get("pos-01");
  if (lumenQcId) {
    const { data: pc } = await db
      .from("pulse_companies")
      .insert({
        user_id: userId,
        name: "Lumen Grid, Inc.",
        domain: "lumengrid.com",
        status: "active",
      })
      .select("id")
      .single();
    if (pc) {
      await db.from("qc_positions").update({ pulse_company_id: pc.id }).eq("id", lumenQcId);
      // Confirmed ledger series (ARR, cash, headcount) the tear sheet cites.
      const ledger = [
        { metric_key: "arr", unit: "usd", as_of: "2025-12-31", value: 2_100_000 },
        { metric_key: "arr", unit: "usd", as_of: "2026-03-31", value: 2_800_000 },
        { metric_key: "cash", unit: "usd", as_of: "2026-03-31", value: 5_400_000 },
        { metric_key: "headcount", unit: "count", as_of: "2026-03-31", value: 34 },
      ];
      for (const row of ledger) {
        await db
          .from("pulse_ledger")
          .insert({ pulse_company_id: pc.id, entered_by: "auto", ...row });
      }
      // A confirmed founder-update observation with a verbatim evidence quote.
      const { data: upd } = await db
        .from("pulse_updates")
        .insert({
          pulse_company_id: pc.id,
          user_id: userId,
          source: "upload",
          subject: "Lumen Grid Q1 2026 update",
          body_text: "ARR crossed 2.8M this quarter, up from 2.1M. Cash 5.4M, 34 people.",
          content_fingerprint: `demo-lumen-${fundId}`,
          status: "extracted",
        })
        .select("id")
        .single();
      if (upd) {
        await db.from("pulse_observations").insert({
          update_id: upd.id,
          pulse_company_id: pc.id,
          user_id: userId,
          metric_key: "arr",
          value: 2_800_000,
          unit: "usd",
          as_of: "2026-03-31",
          status: "confirmed",
          evidence: "ARR crossed 2.8M this quarter, up from 2.1M.",
          needs_review: false,
        });
      }
    }
  }

  // A grounded admin statement (parse skipped) with planted deltas.
  const { data: stmtDoc } = await db
    .from("qc_documents")
    .insert({
      qc_fund_id: fundId,
      kind: "admin_statement",
      period_end: PERIOD,
      filename: "Caldwell-Q1-2026-statement.pdf",
      content_fingerprint: `demo-stmt-${fundId}`,
      parse_status: "parsed",
      markdown: "Caldwell Fund Services capital account statement, period ending March 31, 2026.",
      uploaded_by: userId,
    })
    .select("id")
    .single();
  if (stmtDoc) {
    // Re-derive each LP's computed ending/fees from the math to ground the
    // statement lines, then plant a fee delta on Carrack and an equalization
    // line on Cordillera (the demo reconciliation cards).
    const mathForStmt = await runFundMath({
      periodEnd: PERIOD,
      fund: {
        firstCloseDate: fund.first_close_date,
        feeWindows: buildFeeWindows({
          firstCloseDate: fund.first_close_date,
          baseAnnualPct: t.mgmtFeePct,
          baseBasis: t.basis,
          stepDown: {
            lastDayOfPriorBasis: t.stepDown.from,
            annualPct: t.stepDown.pct,
            basis: t.stepDown.basis,
          },
        }),
        carry: {
          pct: t.carryPct,
          hurdlePct: t.hurdlePct,
          compounding: "annual",
          waterfall: "european",
          catchUpPct: null,
        },
        recyclingCapPct: t.recyclingCapPct,
      },
      lps: lps.map(
        (l: {
          name: string;
          committedUsd: number;
          kind: string;
          feePctOverride: number | null;
          carryExempt: boolean;
        }) => ({
          lpId: lpIdByName.get(l.name) as string,
          name: l.name,
          committedUsd: l.committedUsd,
          feePctOverride: l.kind === "gp_commit" ? null : l.feePctOverride,
          feeExempt: l.kind === "gp_commit",
          carryExempt: l.kind === "gp_commit" || l.carryExempt,
        }),
      ),
      flows: flowRows.map((f) => ({
        lpId: f.lp_id,
        kind: f.kind as "call" | "distribution" | "recallable_distribution",
        amountUsd: f.amount_usd,
        date: f.flow_date,
      })),
      positions: positions.map((p: { positionId: string; name: string; events: unknown[] }) => ({
        positionId: posIdByFixture.get(p.positionId) as string,
        name: p.name,
        events: p.events,
        markUsd:
          marks.find(
            (m: { positionId: string; asOf: string; markUsd: number }) =>
              m.positionId === p.positionId && m.asOf === PERIOD,
          )?.markUsd ?? null,
      })),
    });
    for (const lp of mathForStmt.perLp) {
      const fee =
        lp.name === "Carrack Pension Trust"
          ? Math.round((lp.feesCum - 25000) * 100) / 100
          : lp.feesCum;
      const rows = [
        { field: "contributions", value_usd: lp.contributions },
        { field: "distributions", value_usd: lp.distributions },
        { field: "management_fees", value_usd: fee },
        { field: "ending_balance", value_usd: lp.ending },
        { field: "unfunded_commitment", value_usd: lp.unfundedCommitment },
      ];
      for (const r of rows) {
        await db.from("qc_statement_lines").insert({
          document_id: stmtDoc.id,
          lp_id: lpIdByName.get(lp.name) ?? null,
          lp_name_raw: lp.name,
          period_end: PERIOD,
          field: r.field,
          value_usd: r.value_usd,
          evidence: `${lp.name} | ${r.field.replace(/_/g, " ")} | ${r.value_usd}`,
          grounded: true,
          needs_review: false,
        });
      }
      if (lp.name === "Cordillera Family Office") {
        await db.from("qc_statement_lines").insert({
          document_id: stmtDoc.id,
          lp_id: lpIdByName.get(lp.name) ?? null,
          lp_name_raw: lp.name,
          period_end: PERIOD,
          field: "other",
          label_raw: "Equalization interest - subsequent closing",
          value_usd: 4812.5,
          evidence:
            "Cordillera Family Office | Equalization interest - subsequent closing | 4,812.50",
          grounded: true,
          needs_review: false,
        });
      }
    }
  }
  console.log(
    `SEEDED (realflow): ${FUND_NAME} confirmed + marked + Pulse-linked (Lumen Grid) + grounded admin statement, NO run. Open /vista/2026-q1 and press "Assemble the quarter" for a LIVE run.`,
  );
  process.exit(0);
}

// ----- post: run the math (E2B, deterministic) and seed a succeeded run -----
const byName = lpIdByName;
const mathInput = {
  periodEnd: PERIOD,
  fund: {
    firstCloseDate: fund.first_close_date,
    feeWindows: buildFeeWindows({
      firstCloseDate: fund.first_close_date,
      baseAnnualPct: t.mgmtFeePct,
      baseBasis: t.basis,
      stepDown: {
        lastDayOfPriorBasis: t.stepDown.from,
        annualPct: t.stepDown.pct,
        basis: t.stepDown.basis,
      },
    }),
    carry: {
      pct: t.carryPct,
      hurdlePct: t.hurdlePct,
      compounding: "annual" as const,
      waterfall: "european" as const,
      catchUpPct: null,
    },
    recyclingCapPct: t.recyclingCapPct,
  },
  lps: lps.map(
    (l: {
      lpId: string;
      name: string;
      committedUsd: number;
      kind: string;
      feePctOverride: number | null;
      carryExempt: boolean;
    }) => ({
      lpId: byName.get(l.name) as string,
      name: l.name,
      committedUsd: l.committedUsd,
      feePctOverride: l.kind === "gp_commit" ? null : l.feePctOverride,
      feeExempt: l.kind === "gp_commit",
      carryExempt: l.kind === "gp_commit" || l.carryExempt,
    }),
  ),
  flows: flowRows.map((f) => ({
    lpId: f.lp_id,
    kind: f.kind as "call" | "distribution" | "recallable_distribution",
    amountUsd: f.amount_usd,
    date: f.flow_date,
  })),
  positions: positions.map((p: { positionId: string; name: string; events: unknown[] }) => ({
    positionId: posIdByFixture.get(p.positionId) as string,
    name: p.name,
    events: p.events,
    markUsd:
      marks.find(
        (m: { positionId: string; asOf: string; markUsd: number }) =>
          m.positionId === p.positionId && m.asOf === PERIOD,
      )?.markUsd ?? null,
  })),
};
console.log("running fund math in E2B...");
const math = await runFundMath(mathInput);

const { data: run } = await db
  .from("qc_runs")
  .insert({
    qc_fund_id: fundId,
    kind: "assemble",
    period_end: PERIOD,
    status: "succeeded",
    created_by: userId,
    inputs_fingerprint: "demo-seed",
    report: { math } as never,
    started_at: new Date().toISOString(),
    finished_at: new Date().toISOString(),
  })
  .select("id")
  .single();
if (!run) throw new Error("run insert failed");
const runId = run.id;

// Run-steps for the timeline (all succeeded).
for (const [step, title, summary] of [
  ["gate", "Checking the inputs", "Register confirmed, marks entered, roster on file."],
  [
    "math",
    "Fund arithmetic, computed in code",
    `TVPI ${math.audit.tvpi}, NAV ${math.audit.nav}, every identity check green.`,
  ],
  ["reconcile", "The check against the administrator", "Two items need a look."],
  ["letter", "Drafting the letter", "Drafted from the template."],
] as const) {
  await db.from("qc_run_steps").insert({
    run_id: runId,
    step,
    title,
    status: "succeeded",
    summary,
    started_at: new Date().toISOString(),
    finished_at: new Date().toISOString(),
  });
}

// Planted reconciliation discrepancies (2 visible cards) via the real reconciler.
const reclLines = [];
for (const lp of math.perLp) {
  reclLines.push({
    lpId: lp.lpId,
    lpNameRaw: lp.name,
    field: "ending_balance" as const,
    labelRaw: null,
    valueUsd: lp.ending,
    grounded: true,
    needsReview: false,
  });
}
// fee $25k low on one ordinary LP:
const target = math.perLp.find((l) => l.name === "Carrack Pension Trust");
if (target)
  reclLines.push({
    lpId: target.lpId,
    lpNameRaw: target.name,
    field: "management_fees" as const,
    labelRaw: null,
    valueUsd: Math.round((target.feesCum - 25000) * 100) / 100,
    grounded: true,
    needsReview: false,
  });
// equalization line:
const cord = math.perLp.find((l) => l.name === "Cordillera Family Office");
if (cord)
  reclLines.push({
    lpId: cord.lpId,
    lpNameRaw: cord.name,
    field: "other" as const,
    labelRaw: "Equalization interest - subsequent closing",
    valueUsd: 4812.5,
    grounded: true,
    needsReview: false,
  });

const findings = reconcile({ perLp: math.perLp, lines: reclLines });
for (const f of findings) {
  await db.from("qc_discrepancies").insert({
    run_id: runId,
    lp_id: f.lpId,
    code: f.code,
    computed_usd: f.computedUsd,
    statement_usd: f.statementUsd,
    delta_usd: f.deltaUsd,
    detail: f.detail,
  });
}

// Tear sheets: deterministic stubs (no Pulse link, no Groq).
const fmtUsd = (v: number) =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
for (const p of math.perPosition) {
  const md = [
    `### ${p.name}`,
    `| Position | Amount |\n| --- | --- |\n| Cost basis held | ${fmtUsd(p.cost)} |\n| Realized proceeds | ${fmtUsd(p.realized)} |\n| Fair value (your mark) | ${fmtUsd(p.fmv)} |${p.moic !== null ? `\n| Gross multiple | ${p.moic.toFixed(2)}x |` : ""}`,
    "No confirmed founder data this quarter. The figures above are your position and mark of record.",
  ].join("\n\n");
  await db.from("qc_tear_sheets").insert({
    run_id: runId,
    position_id: p.positionId,
    status: "fallback",
    findings: { metricsCited: 0, evidenceCited: 0 } as never,
    prose_markdown: md,
    used_template: true,
  });
}

// A template-style letter (no Groq).
const letter = [
  "Dear Limited Partners,",
  `This letter reports on ${FUND_NAME} for the first quarter of 2026.`,
  `As of the period end, net asset value stood at ${math.audit.nav}, with a total value to paid-in multiple of ${math.audit.tvpi}, distributions to paid-in of ${math.audit.dpi}, and a net internal rate of return since inception of ${math.audit.net_irr}.`,
  "The full performance detail and per-partner capital accounts follow.",
  "A small number of figures are still being confirmed with our administrator. Any adjustments will be reflected next quarter.",
  "We thank you for your continued partnership.",
  "Sincerely,",
  `${fund.generalPartner}, General Partner`,
].join("\n\n");
await db
  .from("qc_letters")
  .insert({ run_id: runId, status: "drafted", draft_markdown: letter, used_template: true });

console.log(
  `SEEDED (post): ${FUND_NAME} with a succeeded Q1 2026 assemble run. TVPI ${math.audit.tvpi}, NAV ${math.audit.nav}, ${findings.length} discrepancies, ${math.perPosition.length} tear sheets, 1 letter. Visit /vista and /vista/2026-q1.`,
);
process.exit(0);
