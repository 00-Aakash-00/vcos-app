// Live Groq + E2B eval of admin-statement reading and reconciliation against
// the golden fund (fixtures/quarter/statements/*): line grounding + digit
// match, deterministic LP matching, and the pure-code reconciler naming
// EXACTLY the planted discrepancies (clean and rounding fixtures produce
// none). Run: `pnpm dlx tsx scripts/quarter-statement-eval.mts`.
import { readFileSync } from "node:fs";
import { join } from "node:path";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { runFundMath, buildFeeWindows } = await import("../src/lib/quarter/fund-math.ts");
const { extractStatementLines, matchStatementLps } = await import(
  "../src/lib/quarter/statement.ts"
);
const { reconcile } = await import("../src/lib/quarter/reconcile.ts");

import type { StatementLineForRecon } from "../src/lib/quarter/reconcile.ts";

let pass = 0;
let fail = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

const parseCsvLine = (line: string): string[] => {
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

// Build the verified 2026-03-31 per-LP accounts via the (math-gate-proven) engine.
const root = "fixtures/quarter/fund/01-meridian";
const fund = JSON.parse(readFileSync(join(root, "fund.json"), "utf8"));
const lps = JSON.parse(readFileSync(join(root, "lps.json"), "utf8"));
const positions = JSON.parse(readFileSync(join(root, "positions.json"), "utf8"));
const marks = JSON.parse(readFileSync(join(root, "marks.json"), "utf8"));
const flowsCsv = readFileSync(join(root, "flows.csv"), "utf8").trim().split("\n");
const header = parseCsvLine(flowsCsv[0]);
const col = (n: string) => header.indexOf(n);
const byName = new Map(lps.map((l: { name: string; lpId: string }) => [l.name, l.lpId]));
const t = fund.terms;
const math = await runFundMath({
  periodEnd: "2026-03-31",
  fund: {
    firstCloseDate: fund.first_close_date,
    feeWindows: buildFeeWindows({
      firstCloseDate: fund.first_close_date,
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
      compounding: "annual",
      waterfall: "european",
      catchUpPct: null,
    },
    recyclingCapPct: t.recyclingCapPct ?? null,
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
      lpId: l.lpId,
      name: l.name,
      committedUsd: l.committedUsd,
      feePctOverride: l.kind === "gp_commit" ? null : l.feePctOverride,
      feeExempt: l.kind === "gp_commit",
      carryExempt: l.kind === "gp_commit" || l.carryExempt,
    }),
  ),
  flows: flowsCsv.slice(1).map((line) => {
    const c = parseCsvLine(line);
    return {
      lpId: (byName.get(c[col("lp_name")]) as string) ?? "unknown",
      kind: c[col("kind")] as "call" | "distribution" | "recallable_distribution",
      amountUsd: Number(c[col("amount_usd")]),
      date: c[col("flow_date")],
    };
  }),
  positions: positions.map((p: { positionId: string; name: string; events: unknown[] }) => ({
    positionId: p.positionId,
    name: p.name,
    events: p.events,
    markUsd:
      marks.find(
        (m: { positionId: string; asOf: string; markUsd: number }) =>
          m.positionId === p.positionId && m.asOf === "2026-03-31",
      )?.markUsd ?? null,
  })),
});

const roster = (lps as { lpId: string; name: string }[]).map((l) => ({ id: l.lpId, name: l.name }));

async function evalStatement(dir: string) {
  const docRoot = join("fixtures/quarter/statements", dir);
  const markdown = readFileSync(join(docRoot, "doc.md"), "utf8");
  const expected = JSON.parse(readFileSync(join(docRoot, "expected.json"), "utf8")) as {
    expectedDiscrepancies: { code: string; lpName: string | null; approxDeltaUsd: number | null }[];
  };
  const label = `statements/${dir}`;

  const { lines } = await extractStatementLines(markdown);
  ok_(
    `${label} read at least one grounded line per LP`,
    lines.length >= roster.length,
    `lines=${lines.length}`,
  );

  const matched = matchStatementLps(lines, roster);
  const unmatchedNames = matched.filter((l) => l.lpId === null);
  // The clean/rounding statements name every LP; allow extra fund-total rows
  // to be unmatched only if the fixture does not expect them flagged.

  const reconInput: StatementLineForRecon[] = matched.map((l) => ({
    lpId: l.lpId,
    lpNameRaw: l.lpNameRaw,
    field: l.field,
    labelRaw: l.labelRaw,
    valueUsd: l.valueUsd,
    grounded: l.grounded,
    needsReview: l.needsReview,
  }));
  const findings = reconcile({ perLp: math.perLp, lines: reconInput });
  const lpName = (lpId: string | null) => math.perLp.find((p) => p.lpId === lpId)?.name ?? null;

  // ending_balance_mismatch is a LEGITIMATE secondary effect of a misallocated
  // distribution (move $50k of distributions and the ending balance moves too),
  // so it is excluded from the strict "planted" comparison. Grounding failures
  // should not occur (every surviving line grounded), and stray fund-total
  // rows surface as unmatched names, also excluded.
  const SECONDARY = new Set([
    "ending_balance_mismatch",
    "lp_unmatched_statement_line",
    "statement_line_ungrounded",
  ]);
  const substantive = findings.filter((f) => !SECONDARY.has(f.code));
  const gotKeys = substantive.map((f) => `${f.code}|${lpName(f.lpId) ?? ""}`).sort();
  const wantKeys = expected.expectedDiscrepancies.map((d) => `${d.code}|${d.lpName ?? ""}`).sort();

  if (expected.expectedDiscrepancies.length === 0) {
    ok_(
      `${label} ties with zero substantive discrepancies`,
      gotKeys.length === 0,
      gotKeys.join(", "),
    );
    ok_(
      `${label} no spurious ungrounded lines`,
      !findings.some((f) => f.code === "statement_line_ungrounded"),
      `${findings.filter((f) => f.code === "statement_line_ungrounded").length} ungrounded`,
    );
  } else {
    ok_(
      `${label} names exactly the planted substantive discrepancies`,
      JSON.stringify(gotKeys) === JSON.stringify(wantKeys),
      `got [${gotKeys.join(", ")}] want [${wantKeys.join(", ")}]`,
    );
    for (const d of expected.expectedDiscrepancies) {
      if (d.approxDeltaUsd === null) continue;
      const hit = findings.find((f) => f.code === d.code && lpName(f.lpId) === d.lpName);
      if (d.code === "equalization_interest_not_modeled") {
        ok_(
          `${label} ${d.lpName} equalization line carries the statement figure`,
          hit != null && Math.abs((hit.statementUsd ?? 0) - d.approxDeltaUsd) < 1,
          hit ? `${hit.statementUsd}` : "absent",
        );
      } else {
        ok_(
          `${label} ${d.code} on ${d.lpName} delta ~ ${d.approxDeltaUsd}`,
          hit != null && hit.deltaUsd != null && Math.abs(hit.deltaUsd - d.approxDeltaUsd) < 1,
          hit ? `${hit.deltaUsd}` : "absent",
        );
      }
    }
  }
  // Unmatched-name guard: only stray non-LP rows may be unmatched.
  ok_(
    `${label} no roster LP went unmatched`,
    unmatchedNames.every((l) => !roster.some((r) => r.name === l.lpNameRaw)),
    unmatchedNames.map((l) => l.lpNameRaw).join(", "),
  );
}

await evalStatement("01-clean");
await evalStatement("02-inconsistent");
await evalStatement("03-rounding");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
