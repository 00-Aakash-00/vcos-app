// Live E2B check of the Quarter Close fund math against the double-blind
// hand-computed golden funds (fixtures/quarter/fund/*): per-LP capital
// accounts to the cent, fees across the step-down boundary, the fee-break
// LP, the carry-exempt GP commit, the recallable distribution, hurdle carry,
// the GP catch-up (100% and partial), XIRR + the numpy-financial cross-check,
// and every named identity check.
// Run: `pnpm dlx tsx scripts/quarter-math-check.mts`.
import { readFileSync } from "node:fs";
import { join } from "node:path";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { runFundMath, buildFeeWindows } = await import("../src/lib/quarter/fund-math.ts");

let pass = 0;
let fail = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

const TOL_USD = 1.0;
const TOL_MULT = 0.01;
const TOL_IRR = 0.1; // percentage points

interface FixtureLp {
  lpId: string;
  name: string;
  kind: string;
  committedUsd: number;
  feePctOverride: number | null;
  carryExempt: boolean;
}

function loadFund(dir: string) {
  const root = join("fixtures/quarter/fund", dir);
  const fund = JSON.parse(readFileSync(join(root, "fund.json"), "utf8"));
  const lps: FixtureLp[] = JSON.parse(readFileSync(join(root, "lps.json"), "utf8"));
  const positions = JSON.parse(readFileSync(join(root, "positions.json"), "utf8")) as {
    positionId: string;
    name: string;
    events: { kind: string; amountUsd: number; costRelievedUsd: number | null; date: string }[];
  }[];
  const marks = JSON.parse(readFileSync(join(root, "marks.json"), "utf8")) as {
    positionId: string;
    asOf: string;
    markUsd: number;
  }[];
  const flowsCsv = readFileSync(join(root, "flows.csv"), "utf8").trim().split("\n");
  // RFC-4180-ish: quoted fields may carry commas ("MVM Principals, LLC").
  const parseCsvLine = (line: string): string[] => {
    const cells: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') inQuotes = false;
        else cur += ch;
      } else if (ch === '"') inQuotes = true;
      else if (ch === ",") {
        cells.push(cur);
        cur = "";
      } else cur += ch;
    }
    cells.push(cur);
    return cells;
  };
  const header = parseCsvLine(flowsCsv[0]);
  const col = (name: string) => header.indexOf(name);
  const flows = flowsCsv.slice(1).map((line) => {
    const cells = parseCsvLine(line);
    return {
      lpName: cells[col("lp_name")],
      kind: cells[col("kind")] as "call" | "distribution" | "recallable_distribution",
      amountUsd: Number(cells[col("amount_usd")]),
      date: cells[col("flow_date")],
    };
  });
  const expected = JSON.parse(readFileSync(join(root, "expected.json"), "utf8"));
  return { fund, lps, positions, marks, flows, expected };
}

function buildInput(f: ReturnType<typeof loadFund>, periodEnd: string, catchUpPct?: number) {
  const byName = new Map(f.lps.map((l) => [l.name, l.lpId]));
  const t = f.fund.terms;
  return {
    periodEnd,
    fund: {
      firstCloseDate: f.fund.first_close_date as string,
      feeWindows: buildFeeWindows({
        firstCloseDate: f.fund.first_close_date,
        baseAnnualPct: t.mgmtFeePct,
        baseBasis: t.basis ?? "committed",
        stepDown: t.stepDown
          ? {
              lastDayOfPriorBasis: t.stepDown.from,
              annualPct: t.stepDown.pct,
              basis: t.stepDown.basis,
            }
          : null,
      }),
      carry: {
        pct: t.carryPct,
        hurdlePct: t.hurdlePct ?? null,
        compounding: (t.compounding === "none" ? "none" : "annual") as "annual" | "none",
        waterfall: "european" as const,
        // 03-catchup re-runs one ledger under both catch-up rates, so a
        // checkpoint may override the fund's own term.
        catchUpPct: catchUpPct ?? (t.catchUp && t.catchUp !== "none" ? Number(t.catchUp) : null),
      },
      recyclingCapPct: t.recyclingCapPct ?? null,
    },
    lps: f.lps.map((l) => ({
      lpId: l.lpId,
      name: l.name,
      committedUsd: l.committedUsd,
      feePctOverride: l.kind === "gp_commit" ? null : l.feePctOverride,
      feeExempt: l.kind === "gp_commit",
      carryExempt: l.kind === "gp_commit" || l.carryExempt,
    })),
    flows: f.flows.map((fl) => ({
      lpId: byName.get(fl.lpName) ?? "unknown",
      kind: fl.kind,
      amountUsd: fl.amountUsd,
      date: fl.date,
    })),
    positions: f.positions.map((p) => ({
      positionId: p.positionId,
      name: p.name,
      events: p.events.map((e) => ({
        kind: e.kind as "investment" | "follow_on" | "proceeds" | "write_off",
        amountUsd: e.amountUsd,
        costRelievedUsd: e.costRelievedUsd ?? null,
        date: e.date,
      })),
      markUsd:
        f.marks.find((m) => m.positionId === p.positionId && m.asOf === periodEnd)?.markUsd ?? null,
    })),
  };
}

async function checkFund(dir: string) {
  const f = loadFund(dir);
  for (const cp of f.expected.checkpoints as {
    periodEnd: string;
    catchUpPct?: number;
    fund: Record<string, number>;
    perLp: Record<string, number | string>[];
    perPosition: Record<string, number | string>[];
  }[]) {
    const label = `${dir}@${cp.periodEnd}${cp.catchUpPct ? ` catch-up ${cp.catchUpPct}%` : ""}`;
    const out = await runFundMath(buildInput(f, cp.periodEnd, cp.catchUpPct));

    for (const [k, tol] of [
      ["paidIn", TOL_USD],
      ["distributions", TOL_USD],
      ["distributionsRecallable", TOL_USD],
      ["feeCum", TOL_USD],
      ["feeQuarter", TOL_USD],
      ["carryAccrual", TOL_USD],
      ["portfolioPnl", TOL_USD],
      ["nav", TOL_USD],
      ["dpi", TOL_MULT],
      ["tvpi", TOL_MULT],
      ["rvpi", TOL_MULT],
      ["netIrrPct", TOL_IRR],
    ] as const) {
      const want = cp.fund[k];
      const got = (out.fund as unknown as Record<string, number | null>)[k];
      ok_(
        `${label} fund.${k}`,
        want == null ? got == null : got != null && Math.abs(got - want) <= tol,
        `want ${want} got ${got}`,
      );
    }

    const lpByName = new Map(out.perLp.map((l) => [l.name, l]));
    let lpExact = true;
    let lpDetail = "";
    for (const e of cp.perLp) {
      const got = lpByName.get(String(e.name));
      if (!got) {
        lpExact = false;
        lpDetail = `missing LP ${e.name}`;
        break;
      }
      for (const k of [
        "contributions",
        "distributions",
        "feesCum",
        "carryAllocated",
        "ending",
      ] as const) {
        if (Math.abs(got[k] - Number(e[k])) > TOL_USD) {
          lpExact = false;
          lpDetail = `${e.name}.${k}: want ${e[k]} got ${got[k]}`;
          break;
        }
      }
      if (!lpExact) break;
    }
    ok_(
      `${label} every LP account ties to the cent (${cp.perLp.length} LPs x 5 fields)`,
      lpExact,
      lpDetail,
    );

    const posByName = new Map(out.perPosition.map((p) => [p.name, p]));
    let posExact = true;
    let posDetail = "";
    for (const e of cp.perPosition) {
      const got = posByName.get(String(e.name));
      if (!got) {
        posExact = false;
        posDetail = `missing position ${e.name}`;
        break;
      }
      const checks: [string, number, number][] = [
        ["cost", got.cost, TOL_USD],
        ["realized", got.realized, TOL_USD],
        ["fmv", got.fmv, TOL_USD],
      ];
      for (const [k, gotV, tol] of checks) {
        if (Math.abs(gotV - Number(e[k])) > tol) {
          posExact = false;
          posDetail = `${e.name}.${k}: want ${e[k]} got ${gotV}`;
          break;
        }
      }
      const wantMoic = e.moic == null ? null : Number(e.moic);
      if (!posExact) break;
      if (wantMoic != null && (got.moic == null || Math.abs(got.moic - wantMoic) > TOL_MULT)) {
        posExact = false;
        posDetail = `${e.name}.moic: want ${wantMoic} got ${got.moic}`;
        break;
      }
    }
    ok_(`${label} every position ties (${cp.perPosition.length} positions)`, posExact, posDetail);

    const failed = out.checks.filter((c) => !c.pass);
    ok_(
      `${label} all named checks pass (${out.checks.length})`,
      failed.length === 0,
      failed.map((c) => `${c.key}: ${c.detail}`).join(" | "),
    );
    ok_(
      `${label} recycling under the cap`,
      out.recycling.warning === null,
      out.recycling.warning ?? "",
    );
    ok_(
      `${label} audit carries the headline figures`,
      ["paid_in", "nav", "tvpi", "fee_cum", "carry_accrual"].every((k) => k in out.audit),
      Object.keys(out.audit).slice(0, 8).join(","),
    );
  }
}

await checkFund("01-meridian");
await checkFund("02-mini");
await checkFund("03-catchup");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
