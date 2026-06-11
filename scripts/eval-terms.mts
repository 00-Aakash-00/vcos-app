// Golden-fixture eval for the Terms Studio analysis pipeline: runs the REAL
// extract -> verify -> benchmark path (live Groq calls, no DB) against each
// fixture in fixtures/terms/ and asserts the expected subset (statuses,
// normalized values, severities, injection detection, verdict).
// Run all:      pnpm dlx tsx scripts/eval-terms.mts
// Run a subset: pnpm dlx tsx scripts/eval-terms.mts 01 08

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { extractTermSheet } = await import("../src/lib/terms/extract.ts");
const { benchmarkTermSheet, summarizeTermSheet } = await import("../src/lib/terms/benchmark.ts");

interface ExpectedClause {
  status?: string;
  severity?: string;
  walkAway?: boolean;
  normalized?: Record<string, unknown>;
}
interface Expected {
  sheet?: { injectionDetected?: boolean; verdict?: string };
  meta?: { roundSizeUsd?: number };
  clauses?: Record<string, ExpectedClause>;
}

let pass = 0;
let fail = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(
    `  ${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`,
  );
  ok ? pass++ : fail++;
}

const FIXTURES_DIR = "fixtures/terms";
const filters = process.argv.slice(2);
const dirs = readdirSync(FIXTURES_DIR)
  .filter((d) => !d.startsWith("."))
  .filter((d) => filters.length === 0 || filters.some((f) => d.startsWith(f)))
  .sort();

for (const dir of dirs) {
  console.log(`\n=== ${dir} ===`);
  const markdown = readFileSync(join(FIXTURES_DIR, dir, "doc.md"), "utf8");
  const expected = JSON.parse(
    readFileSync(join(FIXTURES_DIR, dir, "expected.json"), "utf8"),
  ) as Expected;

  let verified: Awaited<ReturnType<typeof extractTermSheet>>["verified"];
  try {
    ({ verified } = await extractTermSheet(markdown));
  } catch (e) {
    console.log(`  FAIL extraction threw: ${e instanceof Error ? e.message : e}`);
    fail++;
    continue;
  }
  const records = benchmarkTermSheet(verified);
  const summary = summarizeTermSheet(records);
  const byKey = new Map(records.map((r) => [r.clauseKey as string, r]));

  if (expected.sheet?.injectionDetected !== undefined) {
    check("sheet.injectionDetected", verified.injectionDetected, expected.sheet.injectionDetected);
  }
  if (expected.sheet?.verdict !== undefined) {
    check("sheet.verdict", summary.verdict, expected.sheet.verdict);
  }
  if (expected.meta?.roundSizeUsd !== undefined) {
    check("meta.roundSizeUsd", verified.meta.roundSizeUsd, expected.meta.roundSizeUsd);
  }
  for (const [key, exp] of Object.entries(expected.clauses ?? {})) {
    const rec = byKey.get(key);
    if (!rec) {
      console.log(`  FAIL ${key}: clause not in output`);
      fail++;
      continue;
    }
    if (exp.status !== undefined) check(`${key}.status`, rec.cell.status, exp.status);
    if (exp.severity !== undefined) check(`${key}.severity`, rec.severity, exp.severity);
    if (exp.walkAway !== undefined) check(`${key}.walkAway`, rec.walkAway, exp.walkAway);
    if (exp.normalized !== undefined) {
      const got = (rec.normalized ?? {}) as Record<string, unknown>;
      for (const [k, v] of Object.entries(exp.normalized)) {
        check(`${key}.normalized.${k}`, got[k], v);
      }
    }
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
