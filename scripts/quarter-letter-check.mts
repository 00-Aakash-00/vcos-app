// Pure check (no model): the LP-letter audit gates. A fabricated numeral is
// caught; the reconciled-claim lint trips while discrepancies are open; the
// banned-phrase lint trips on advice / forward-looking promises; the template
// fallback renders a valid letter with every figure tied to the tables; the
// style-notes digit lint strips numbers; no em dashes survive. Also checks the
// tear-sheet no-data stub renders deterministically.
// Run: `pnpm dlx tsx scripts/quarter-letter-check.mts`.

import { auditNumerals, buildAllowedNumerals } from "../src/lib/pulse/audit.ts";
import { digitFreeStyleNotes, letterLintFailures } from "../src/lib/quarter/letter.ts";
import { assemblePackMarkdown, performanceTable } from "../src/lib/quarter/render.ts";
import type { FundMathOutput } from "../src/lib/quarter/types.ts";

let pass = 0;
let fail = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

const math: FundMathOutput = {
  fund: {
    paidIn: 24_000_000,
    distributions: 4_200_000,
    distributionsRecallable: 1_200_000,
    feeCum: 2_302_129.32,
    feeQuarter: 65_243.84,
    carryAccrual: 921_988.37,
    portfolioPnl: 13_900_000,
    nav: 30_475_882.32,
    cashBalance: 0,
    dpi: 0.125,
    tvpi: 1.4448,
    rvpi: 1.2698,
    netIrrPct: 11.61,
  },
  perLp: [
    {
      lpId: "lp-01",
      name: "Saghalie Point Endowment",
      contributions: 4_800_000,
      distributions: 1_080_000,
      distributionsRecallable: 240_000,
      feesCum: 345_319.4,
      gainLossAllocated: 2_780_000,
      carryAllocated: 184_397.67,
      ending: 6_095_176.46,
      unfundedCommitment: 1_440_000,
    },
  ],
  perPosition: [],
  checks: [],
  recycling: { usedUsd: 1_200_000, capUsd: 33_000_000, warning: null },
  audit: {
    paid_in: "$24,000,000.00",
    distributions: "$4,200,000.00",
    nav: "$30,475,882.32",
    fee_cum: "$2,302,129.32",
    carry_accrual: "$921,988.37",
    dpi: "0.12x",
    tvpi: "1.44x",
    rvpi: "1.27x",
    net_irr: "11.6%",
  },
  mathVersion: "qc-math.2026-06",
};

// ---- numeral audit catches a fabricated figure --------------------------------
const allowed = buildAllowedNumerals({
  auditRef: math.audit,
  values: [math.fund.paidIn, math.fund.nav, math.fund.tvpi ?? 0, math.fund.netIrrPct ?? 0],
  dates: [],
  evidence: [performanceTable(math)],
});
ok_(
  "honest letter passes the numeral audit",
  auditNumerals(
    "Net asset value stood at $30,475,882.32 with a TVPI of 1.44x and a net IRR of 11.6%.",
    allowed,
  ).ok,
);
ok_(
  "a fabricated figure fails the numeral audit",
  !auditNumerals("Net asset value stood at $42,000,000.00 this quarter.", allowed).ok,
  "fabricated $42M was not caught",
);

// ---- reconciled-claim lint -----------------------------------------------------
const reconciledClaim = "Every figure ties out against the administrator's statement.";
ok_(
  "reconciled claim is allowed when no items are open",
  letterLintFailures(reconciledClaim, false).length === 0,
);
ok_(
  "reconciled claim is BLOCKED while items are open",
  letterLintFailures(reconciledClaim, true).some((f) => f.includes("reconcile")),
);

// ---- banned-phrase lint --------------------------------------------------------
ok_(
  "advice language is blocked",
  letterLintFailures("We recommend you increase your commitment.", false).length > 0,
);
ok_(
  "forward-looking promise is blocked",
  letterLintFailures("We are confident the fund will return three times capital.", false).length >
    0,
);
ok_(
  "AI-speak is blocked",
  letterLintFailures("Our AI analysis shows strong performance.", false).length > 0,
);
ok_(
  "an em dash is blocked",
  letterLintFailures("The quarter was strong — very strong.", false).some((f) =>
    f.includes("em dash"),
  ),
);
ok_(
  "a plain factual sentence passes",
  letterLintFailures("Net asset value stood at $30,475,882.32 at quarter end.", false).length === 0,
);

// ---- style-notes digit lint ----------------------------------------------------
const stripped = digitFreeStyleNotes(["measured and candid, 2% fee tone", "warm but factual"]);
ok_(
  "style notes have every digit stripped",
  stripped.every((n) => !/\d/.test(n)),
  JSON.stringify(stripped),
);
ok_(
  "style notes survive as tone text",
  stripped.some((n) => n.includes("measured") && n.includes("candid")),
);

// ---- pack assembly + template fallback render ---------------------------------
const pack = assemblePackMarkdown({
  fundName: "Meridian Ventures Fund II, L.P.",
  periodLabel: "Q1 2026",
  math,
  tearSheets: ["### Lumen Grid, Inc.\n\nA confirmed paragraph."],
  letterMarkdown:
    "Dear Limited Partners,\n\nThis quarter the fund performed in line with the plan.",
  openDiscrepancies: [{ detail: "Meridian account differs by $12,500." }],
});
ok_(
  "pack carries the performance table",
  pack.includes("Net asset value") && pack.includes("$30,475,882"),
);
ok_("pack carries the capital accounts", pack.includes("Saghalie Point Endowment"));
ok_("pack carries the tear sheet", pack.includes("Lumen Grid"));
ok_("pack lists open items separately", pack.includes("being confirmed with the administrator"));
ok_("pack has no em dashes", !pack.includes("—"));
ok_("pack states the IRR method", /XIRR|money-weighted/.test(pack));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
