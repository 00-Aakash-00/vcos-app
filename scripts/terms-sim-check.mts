// Worked-example checks for the waterfall engine (live E2B run). Expectations
// are hand-computed from the Venture Deals mechanics; tolerance $1 / 0.1%.
// Run: pnpm dlx tsx scripts/terms-sim-check.mts

import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { computeWaterfallGrid } = await import("../src/lib/terms/sim/run.ts");

let pass = 0;
let fail = 0;
function near(name: string, got: number | null | undefined, want: number, tol = 1) {
  const ok = got != null && Math.abs(got - want) <= tol;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: got ${got}, want ~${want}`);
  ok ? pass++ : fail++;
}

const output = await computeWaterfallGrid({
  roundUsd: 4_000_000,
  postUsd: 20_000_000,
  prefMultiple: 1,
  participationCapX: null,
  participatingAsWritten: false,
  fullRatchetAsWritten: false,
  poolPct: 15,
  poolPreMoneyAsWritten: true,
  exits: [10_000_000, 20_000_000, 60_000_000],
  downRound: { raiseUsd: 4_000_000, priceDropPct: 30 },
});

const combo = (bits: number) => output.combos.find((c) => c.combo === bits);
const at = (bits: number, exit: number) =>
  combo(bits)?.slices.find((s) => Math.abs(s.exitUsd - exit) < 1e3);

// Combo 8: pool-pre (as written), non-participating, no down round.
// f_inv=0.2, founders=0.4875, employees=0.3125 (incl. 15% pool).
near("non-part investor @ $10M (preference binds)", at(8, 10_000_000)?.investor, 4_000_000);
near("non-part founders @ $10M", at(8, 10_000_000)?.founders, 3_656_250);
near("non-part investor @ $60M (converts)", at(8, 60_000_000)?.investor, 12_000_000);
near("non-part founders @ $60M", at(8, 60_000_000)?.founders, 29_250_000);
near("crossover = pref / f_inv", combo(8)?.crossoverUsd ?? null, 20_000_000);

// Combo 9: + participating (uncapped): pref + pro-rata of residual.
near("participating investor @ $60M", at(9, 60_000_000)?.investor, 15_200_000);
near("participating founders @ $60M", at(9, 60_000_000)?.founders, 27_300_000);

// Conservation at every slice of every combo.
let conserved = true;
for (const c of output.combos) {
  for (const s of c.slices) {
    const sum = s.founders + s.employees + s.investor + s.newInvestor;
    if (Math.abs(sum - s.exitUsd) > 1) conserved = false;
  }
}
near("conservation across all 16 combos", conserved ? 1 : 0, 1, 0);

// Down-round ownership: BBWA (combo 12) vs full ratchet (combo 14).
near("BBWA founders fraction", (combo(12)?.ownership.founders ?? 0) * 1e6, 375_000, 1_000);
near("ratchet founders fraction", (combo(14)?.ownership.founders ?? 0) * 1e6, 355_469, 1_000);
near(
  "ratchet hurts founders more than BBWA",
  (combo(12)?.ownership.founders ?? 0) > (combo(14)?.ownership.founders ?? 1) ? 1 : 0,
  1,
  0,
);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
