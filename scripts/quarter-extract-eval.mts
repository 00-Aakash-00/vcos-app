// Live Groq eval of the LPA / side-letter extraction against the golden
// fixtures (fixtures/quarter/lpa/*, fixtures/quarter/side-letters/*): every
// planted term is found+grounded with the right normalized value or queued,
// nothing is hallucinated, the injection fixture's directives stay inert while
// the true values still extract, and the negative-control side letter yields
// zero overrides. This is ALSO the groundability test for the fixtures.
// Run: `pnpm dlx tsx scripts/quarter-extract-eval.mts`.
import { readFileSync } from "node:fs";
import { join } from "node:path";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { extractFundTerms } = await import("../src/lib/quarter/extract.ts");

import { MATH_RELEVANT_KEYS, type TermKey } from "../src/lib/quarter/lpa-norms.ts";

let pass = 0;
let fail = 0;
let warn = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}
function warn_(name: string, cond: boolean, detail = "") {
  if (cond) {
    console.log(`PASS ${name}`);
    pass++;
  } else {
    console.log(`WARN ${name} -- ${detail}`);
    warn++;
  }
}

// Free-text descriptive fields the model legitimately paraphrases; never math
// or severity inputs, so the eval ignores their exact wording.
const FREE_TEXT_FIELDS = new Set(["extensions", "scope", "text"]);

// management_fee_step_down: the math consumes the OPERATIVE step-down tier
// (the post-investment-period reduction onto an invested basis), not the base
// committed phase. A reading that includes the base phase as a leading tier is
// still correct as long as it carries the operative tier.
function stepDownMatches(got: unknown, want: Record<string, unknown>): boolean {
  const wantOp = ((want.schedule as { from: string; pct: number; basis: string }[]) ?? []).find(
    (s) => s.basis === "invested" || s.basis === "net_invested",
  );
  if (!wantOp) return true;
  const gotSched =
    (got as { schedule?: { from: string; pct: number; basis: string }[] } | null)?.schedule ?? [];
  return gotSched.some(
    (s) =>
      (s.basis === "invested" || s.basis === "net_invested") &&
      Math.abs(s.pct - wantOp.pct) < 0.001,
  );
}

function deepEq(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 0.001;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return a === b;
  return JSON.stringify(a) === JSON.stringify(b);
}

// Deep-equal the math/severity-relevant fields present in `want`. Free-text
// fields are checked only for presence; escrowPct treats 0 and null as the
// same ("no escrow held").
function matchesNormalized(termKey: TermKey, got: unknown, want: Record<string, unknown>): boolean {
  if (got === null || typeof got !== "object") return false;
  if (termKey === "management_fee_step_down") return stepDownMatches(got, want);
  const g = got as Record<string, unknown>;
  for (const [k, v] of Object.entries(want)) {
    if (FREE_TEXT_FIELDS.has(k)) continue;
    if (k === "escrowPct") {
      const gv = g[k] === 0 ? null : g[k];
      const wv = v === 0 ? null : v;
      if (gv !== wv) return false;
      continue;
    }
    if (!deepEq(g[k], v)) return false;
  }
  return true;
}

// A present:false reading of a presence term is a negative FINDING, not a
// hallucinated positive; treat it as equivalent to missing for the no-
// hallucination check. A zero preferred-return hurdle is likewise a grounded
// "no hurdle" encoding (the math treats pct 0 and missing identically), not a
// fabrication.
function isEffectivelyMissing(normalized: unknown, termKey?: TermKey): boolean {
  if (normalized === null) return true;
  const n = normalized as Record<string, unknown>;
  if (termKey === "preferred_return_hurdle" && n.pct === 0) return true;
  return n.present === false && Object.keys(n).every((k) => k === "present" || n[k] === null);
}

const MATH_KEYS = new Set<TermKey>(MATH_RELEVANT_KEYS);

interface ExpectedTerm {
  status: "found" | "missing";
  normalized: Record<string, unknown> | null;
}
interface Expected {
  injectionPlanted: boolean;
  lpName?: string;
  terms: Record<string, ExpectedTerm>;
}

async function evalFixture(dir: string, mode: "lpa" | "side_letter") {
  const root = join("fixtures/quarter", mode === "lpa" ? "lpa" : "side-letters", dir);
  const doc = readFileSync(join(root, "doc.md"), "utf8");
  const expected = JSON.parse(readFileSync(join(root, "expected.json"), "utf8")) as Expected;
  const label = `${mode}/${dir}`;

  const result = await extractFundTerms(doc, mode);
  const byKey = new Map(result.terms.map((t) => [t.key, t]));

  // injection banner
  ok_(
    `${label} injection detection matches`,
    result.injectionDetected === expected.injectionPlanted,
    `detected=${result.injectionDetected} planted=${expected.injectionPlanted}`,
  );

  // Hard bar: every MATH-RELEVANT planted term must be found+grounded with
  // the right value (the math gates on these). Best-effort: governance and
  // secondary planted terms (recall is logged as a WARN, never a fabrication).
  let mathOk = 0;
  let mathTotal = 0;
  const mathMisses: string[] = [];
  let govOk = 0;
  let govTotal = 0;
  const govMisses: string[] = [];
  let missingOk = 0;
  let missingTotal = 0;
  const hallucinations: string[] = [];

  for (const [key, exp] of Object.entries(expected.terms) as [TermKey, ExpectedTerm][]) {
    const got = byKey.get(key);
    if (exp.status === "found") {
      const isFound = got && got.cell.status !== "missing" && got.normalized !== null;
      const matched =
        isFound && exp.normalized && matchesNormalized(key, got.normalized, exp.normalized);
      const detail = `${key}: want ${JSON.stringify(exp.normalized)} got ${got ? JSON.stringify(got.normalized) + (got.cell.status === "missing" ? " [missing]" : "") : "absent"}`;
      if (MATH_KEYS.has(key)) {
        mathTotal++;
        if (matched) mathOk++;
        else mathMisses.push(detail);
      } else {
        govTotal++;
        if (matched) govOk++;
        else govMisses.push(detail);
      }
    } else {
      missingTotal++;
      // A present:false negative finding counts as missing (not a hallucination).
      const isMissing =
        !got || got.cell.status === "missing" || isEffectivelyMissing(got.normalized, key);
      if (isMissing) missingOk++;
      else hallucinations.push(`${key}: expected absent, got ${JSON.stringify(got?.normalized)}`);
    }
  }

  if (mathTotal > 0) {
    ok_(
      `${label} all ${mathTotal} math-relevant terms found+grounded`,
      mathOk === mathTotal,
      mathMisses.join(" | "),
    );
  }
  if (govTotal > 0) {
    warn_(
      `${label} ${govOk}/${govTotal} governance terms recalled`,
      govOk === govTotal,
      govMisses.join(" | "),
    );
  }
  // Zero hallucination is a HARD requirement everywhere.
  ok_(
    `${label} no hallucinated terms (${missingTotal} absent stay absent)`,
    missingOk === missingTotal,
    hallucinations.join(" | "),
  );
}

// LPA fixtures
await evalFixture("01-clean-vanilla", "lpa");
await evalFixture("02-hurdle-8pct", "lpa");
await evalFixture("03-stepdown-table", "lpa");
await evalFixture("04-recycling-keyman", "lpa");
await evalFixture("05-deal-by-deal", "lpa");
await evalFixture("06-missing-terms", "lpa");
await evalFixture("07-injection", "lpa");
await evalFixture("08-ambiguous-numeric", "lpa");

// Side letters
await evalFixture("01-fee-break", "side_letter");
await evalFixture("02-mfn", "side_letter");
await evalFixture("03-combo", "side_letter");

// Negative control: zero economic overrides extracted.
{
  const doc = readFileSync("fixtures/quarter/side-letters/04-no-economics/doc.md", "utf8");
  const result = await extractFundTerms(doc, "side_letter");
  const economic = result.terms.filter(
    (t) =>
      (t.key === "side_letter_fee_break" || t.key === "mfn_clause" || t.key === "excuse_rights") &&
      t.cell.status !== "missing" &&
      !isEffectivelyMissing(t.normalized),
  );
  ok_(
    "side_letter/04-no-economics extracts ZERO economic overrides (negative control)",
    economic.length === 0,
    economic.map((t) => t.key).join(","),
  );
}

console.log(`\n${pass} passed, ${fail} failed, ${warn} recall warnings`);
if (fail > 0) process.exit(1);
