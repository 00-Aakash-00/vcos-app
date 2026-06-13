// Pure check (no model, no DB): the reconciler against the golden fund's
// verified per-LP accounts. A statement that matches computes zero findings;
// planted deltas surface as EXACTLY the named discrepancy codes; whole-dollar
// rounding stays inside tolerance; unmatched names, unconfirmed lines, and
// not-modeled line items are named, never absorbed.
// Run: `pnpm dlx tsx scripts/quarter-recon-check.mts`.
import { readFileSync } from "node:fs";

import {
  RECON_TOLERANCE_USD,
  reconcile,
  type StatementLineForRecon,
} from "../src/lib/quarter/reconcile.ts";
import type { FundMathLpResult } from "../src/lib/quarter/types.ts";

let pass = 0;
let fail = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

// The verified 2026-03-31 checkpoint: per-LP truths.
const expected = JSON.parse(
  readFileSync("fixtures/quarter/fund/01-meridian/expected.json", "utf8"),
);
const lpsFixture = JSON.parse(
  readFileSync("fixtures/quarter/fund/01-meridian/lps.json", "utf8"),
) as {
  lpId: string;
  name: string;
  committedUsd: number;
}[];
const cp = expected.checkpoints.find(
  (c: { periodEnd: string }) => c.periodEnd === "2026-03-31",
) as {
  perLp: {
    name: string;
    contributions: number;
    distributions: number;
    feesCum: number;
    carryAllocated: number;
    ending: number;
  }[];
};

const committedByName = new Map(lpsFixture.map((l) => [l.name, l.committedUsd]));
const recallableShare = (name: string) => {
  // The single recallable distribution was $1.2M fund-level, pro-rata.
  const committed = committedByName.get(name) ?? 0;
  return Math.round(((1_200_000 * committed) / 30_000_000) * 100) / 100;
};

const perLp: FundMathLpResult[] = cp.perLp.map((l, i) => ({
  lpId: `lp-${String(i + 1).padStart(2, "0")}`,
  name: l.name,
  contributions: l.contributions,
  distributions: l.distributions,
  distributionsRecallable: recallableShare(l.name),
  feesCum: l.feesCum,
  gainLossAllocated: 0, // not used below; the statement field nets carry
  carryAllocated: l.carryAllocated,
  ending: l.ending,
  unfundedCommitment:
    Math.round(
      ((committedByName.get(l.name) ?? 0) - l.contributions + recallableShare(l.name)) * 100,
    ) / 100,
}));
// gain_loss for the statement = ending - contributions + distributions + fees
for (const lp of perLp) {
  lp.gainLossAllocated =
    Math.round(
      (lp.ending - lp.contributions + lp.distributions + lp.feesCum + lp.carryAllocated) * 100,
    ) / 100;
}

const FIELDS = [
  "contributions",
  "distributions",
  "management_fees",
  "allocated_gain_loss",
  "ending_balance",
  "unfunded_commitment",
] as const;

function cleanLines(): StatementLineForRecon[] {
  const lines: StatementLineForRecon[] = [];
  for (const lp of perLp) {
    const values: Record<(typeof FIELDS)[number], number> = {
      contributions: lp.contributions,
      distributions: lp.distributions,
      management_fees: lp.feesCum,
      allocated_gain_loss: Math.round((lp.gainLossAllocated - lp.carryAllocated) * 100) / 100,
      ending_balance: lp.ending,
      unfunded_commitment: lp.unfundedCommitment,
    };
    for (const field of FIELDS) {
      lines.push({
        lpId: lp.lpId,
        lpNameRaw: lp.name,
        field,
        labelRaw: null,
        valueUsd: values[field],
        grounded: true,
        needsReview: false,
      });
    }
  }
  return lines;
}

// ---- 1. clean statement -> zero findings -------------------------------------
ok_(
  "clean statement ties with zero findings",
  reconcile({ perLp, lines: cleanLines() }).length === 0,
  JSON.stringify(reconcile({ perLp, lines: cleanLines() }).slice(0, 2)),
);

// ---- 2. whole-dollar rounding stays inside tolerance --------------------------
const rounded = cleanLines().map((l) => ({ ...l, valueUsd: Math.round(l.valueUsd) }));
ok_("whole-dollar rounding ties (under $1)", reconcile({ perLp, lines: rounded }).length === 0);

// ---- 3. the three planted deltas, named exactly --------------------------------
const planted = cleanLines();
// (a) fee $25,000 lower on a mid-size LP
const feeLine = planted.find((l) => l.lpId === "lp-04" && l.field === "management_fees");
if (feeLine) feeLine.valueUsd = Math.round((feeLine.valueUsd - 25_000) * 100) / 100;
// (b) distribution misallocated +/- $50,000 between two LPs
const distA = planted.find((l) => l.lpId === "lp-02" && l.field === "distributions");
const distB = planted.find((l) => l.lpId === "lp-03" && l.field === "distributions");
if (distA) distA.valueUsd += 50_000;
if (distB) distB.valueUsd -= 50_000;
// (c) an equalization-interest line item
planted.push({
  lpId: "lp-11",
  lpNameRaw: perLp[10]?.name ?? "Cordillera Family Office",
  field: "other",
  labelRaw: "Equalization interest - subsequent closing",
  valueUsd: 4812.5,
  grounded: true,
  needsReview: false,
});
const found = reconcile({ perLp, lines: planted });
ok_(
  "planted deltas produce exactly 4 findings",
  found.length === 4,
  JSON.stringify(found.map((f) => f.code)),
);
ok_(
  "fee delta named fee_mismatch on the right LP",
  found.some(
    (f) =>
      f.code === "fee_mismatch" && f.lpId === "lp-04" && Math.abs((f.deltaUsd ?? 0) + 25_000) < 1,
  ),
);
ok_(
  "misallocation named distributions_mismatch on BOTH LPs",
  found.filter((f) => f.code === "distributions_mismatch").length === 2,
);
ok_(
  "equalization line named equalization_interest_not_modeled",
  found.some((f) => f.code === "equalization_interest_not_modeled" && f.lpId === "lp-11"),
);
ok_(
  "trace sentences carry both figures",
  found
    .filter((f) => f.deltaUsd !== null)
    .every((f) => f.detail.includes("$") && f.detail.includes("difference")),
);

// ---- 4. unmatched, unconfirmed, missing, offsets -------------------------------
const edge = cleanLines().slice(0, 6); // one LP's lines only
edge.push({
  lpId: null,
  lpNameRaw: "Caldwell Escrow Account",
  field: "ending_balance",
  labelRaw: null,
  valueUsd: 10_000,
  grounded: true,
  needsReview: false,
});
edge.push({
  lpId: "lp-01",
  lpNameRaw: perLp[0].name,
  field: "contributions",
  labelRaw: null,
  valueUsd: 999,
  grounded: false,
  needsReview: true,
});
edge.push({
  lpId: "lp-01",
  lpNameRaw: perLp[0].name,
  field: "other",
  labelRaw: "Director fee offset credit",
  valueUsd: 1500,
  grounded: true,
  needsReview: false,
});
const edgeFindings = reconcile({ perLp: perLp.slice(0, 2), lines: edge });
ok_(
  "unmatched statement name is named",
  edgeFindings.some(
    (f) => f.code === "lp_unmatched_statement_line" && f.detail.includes("Caldwell"),
  ),
);
ok_(
  "unconfirmed line is excluded and named",
  edgeFindings.some((f) => f.code === "statement_line_ungrounded"),
);
ok_(
  "offset line item named fee_offset_not_modeled",
  edgeFindings.some((f) => f.code === "fee_offset_not_modeled"),
);
ok_(
  "LP absent from the statement is named",
  edgeFindings.some((f) => f.code === "lp_missing_from_statement" && f.lpId === perLp[1].lpId),
);
ok_(
  "the unconfirmed 999 line did NOT produce a contributions mismatch",
  !edgeFindings.some((f) => f.code === "contributions_mismatch"),
);

// ---- 5. tolerance is exactly $1 ------------------------------------------------
const tolLines = cleanLines()
  .slice(0, 6)
  .map((l) => ({ ...l }));
tolLines[0].valueUsd += RECON_TOLERANCE_USD; // exactly at tolerance: ties
const atTol = reconcile({ perLp: [perLp[0]], lines: tolLines });
ok_("a $1.00 difference ties", atTol.length === 0, JSON.stringify(atTol.map((f) => f.code)));
tolLines[0].valueUsd += 0.02; // just over
ok_("a $1.02 difference is named", reconcile({ perLp: [perLp[0]], lines: tolLines }).length === 1);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
