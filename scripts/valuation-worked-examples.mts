// Validates every valuation method against the research worked examples (Venture
// Deals + Damodaran). Run from the repo root: `pnpm dlx tsx scripts/valuation-worked-examples.mts`.
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const { runValuation } = await import("../src/lib/clarity/valuation/run.ts");

let pass = 0;
let fail = 0;
function check(name: string, got: number | undefined, want: number, tol = 0.01) {
  const ok = got !== undefined && Math.abs(got - want) <= Math.abs(want) * tol + 1e-6;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: got ${got}, want ~${want}`);
  ok ? pass++ : fail++;
}

const dcf = await runValuation("dcf", {
  fcfs: [10, 14, 18, 22, 26],
  wacc: 0.12,
  terminal_growth: 0.03,
  net_debt: 20,
});
check("dcf.pv_fcf", dcf.pv_fcf as number, 61.63, 0.02);
check("dcf.enterprise_value", dcf.enterprise_value as number, 230.4, 0.02);
check("dcf.equity_value", dcf.equity_value as number, 210.4, 0.02);

const vc = await runValuation("vc_method", {
  investment: 8_000_000,
  exit_value: 135_000_000,
  roi: 5,
});
check("vc.post_money", vc.post_money as number, 27_000_000);
check("vc.pre_money", vc.pre_money as number, 19_000_000);
check("vc.investor_pct_now", vc.investor_pct_now as number, 0.2963, 0.01);

const safe = await runValuation("safe_conversion", {
  investment: 200_000,
  cap: 4_000_000,
  cap_denominator_shares: 10_000_000,
});
check("safe.conversion_pps", safe.conversion_pps as number, 0.4);
check("safe.shares_issued", safe.shares_issued as number, 500_000);
check("safe.ownership_pct_at_cap", safe.ownership_pct_at_cap as number, 0.05);

const berkus = await runValuation("berkus", {
  factors: {
    idea: 500_000,
    prototype: 400_000,
    team: 500_000,
    relationships: 300_000,
    rollout: 200_000,
  },
});
check("berkus.pre_money", berkus.pre_money as number, 1_900_000);

const sc = await runValuation("scorecard", {
  regional_avg: 1_500_000,
  comparisons: {
    team: 1.25,
    opportunity: 1.5,
    product: 1.5,
    competition: 1.0,
    marketing: 0.8,
    need: 1.0,
    other: 1.0,
  },
  weights: {
    team: 0.3,
    opportunity: 0.25,
    product: 0.15,
    competition: 0.1,
    marketing: 0.1,
    need: 0.05,
    other: 0.05,
  },
});
check("scorecard.multiplier", sc.multiplier as number, 1.255, 0.01);
check("scorecard.pre_money", sc.pre_money as number, 1_882_500, 0.01);

const rfs = await runValuation("risk_factor_summation", {
  base_value: 3_080_000,
  scores: {
    management: 2,
    stage: 1,
    legislation: 0,
    manufacturing: 0,
    sales: -1,
    funding: 0,
    competition: 0,
    technology: 0,
    litigation: 0,
    international: 0,
    reputation: 0,
    exit: 0,
  },
});
check("rfs.pre_money", rfs.pre_money as number, 3_580_000);

const fc = await runValuation("first_chicago", {
  scenarios: [
    [180_000_000, 0.25],
    [120_000_000, 0.6],
    [50_000_000, 0.15],
  ],
});
check("first_chicago.valuation", fc.valuation as number, 124_500_000);

const mult = await runValuation("multiple_valuation", {
  metric: 4_000_000,
  multiple: 9,
  net_debt: 1_000_000,
});
check("multiple.enterprise_value", mult.enterprise_value as number, 36_000_000);
check("multiple.equity_value", mult.equity_value as number, 35_000_000);

const rm = await runValuation("round_math", {
  pre_money: 8_000_000,
  investment: 2_000_000,
  pre_fd_shares: 8_000_000,
  pool_pct: 0.1,
});
check("round_math.investor_pct", rm.investor_pct as number, 0.2);
check("round_math.price_per_share", rm.price_per_share as number, 0.875, 0.01);
check("round_math.founder_pct", rm.founder_pct as number, 0.7, 0.01);

const wf = await runValuation("cap_table_waterfall", {
  exit_value: 40_000_000,
  series: [
    {
      name: "Series A",
      investment: 5_000_000,
      pref_mult: 1,
      participating: false,
      as_conv_shares: 2_500_000,
      seniority: 1,
    },
  ],
  common_shares: 7_500_000,
});
const aPay = (wf.series as Record<string, { payout: number }>)["Series A"].payout;
check("waterfall.seriesA_converts_to", aPay, 10_000_000);
check("waterfall.common_payout", wf.common_payout as number, 30_000_000);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
