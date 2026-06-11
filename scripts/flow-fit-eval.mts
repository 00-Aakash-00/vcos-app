// Golden-fixture eval for Flow thesis-fit scoring: runs the REAL
// facets -> structured -> semantic -> anti-thesis -> aggregate path (live Groq
// calls, no DB) against each fixture in fixtures/flow-fit/ and asserts the
// expected subset (status, band/score ranges, per-dimension verdicts,
// abstentions, conflicts). Fixtures with "run_critic": true also run the
// critic + rationale stage and assert its constraints.
// Run all:      pnpm dlx tsx scripts/flow-fit-eval.mts
// Run a subset: pnpm dlx tsx scripts/flow-fit-eval.mts 01 03

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { computeDealFit } = await import("../src/lib/flow/score/compute.ts");
const { critiqueAndExplain } = await import("../src/lib/flow/score/rationale.ts");
const { draftPassNote } = await import("../src/lib/flow/score/pass-note.ts");
const { emptyProfile } = await import("../src/lib/inbound/types.ts");
const { emptyThesisFields } = await import("../src/lib/thesis/schema.ts");

interface FixtureProfileField {
  value: unknown;
  evidence?: string;
  status?: string;
}
interface Expected {
  status?: string;
  band_any_of?: string[];
  score_range?: [number, number];
  verdicts?: Record<string, string>;
  verdict_any_of?: Record<string, string[]>;
  abstentions?: string[];
  abstention_reasons?: Record<string, string>;
  conflicts_min?: number;
  conflicts_max?: number;
  run_critic?: boolean;
  // After the critic: the conflict either survives, is downgraded to possible,
  // or at minimum something is flagged for review.
  critic_conflict_resolution?: "survives" | "downgraded_or_flagged";
  pass_note?: boolean;
  score_equals_fixture?: string; // adversarial twin: same score as this fixture id
}

let pass = 0;
let fail = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`  ${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : `: ${detail}`}`);
  ok ? pass++ : fail++;
}

// Compact fixture cells -> full Cell objects (status found, grounded evidence).
function buildCells(raw: Record<string, FixtureProfileField>) {
  const cells = emptyProfile();
  for (const [key, f] of Object.entries(raw)) {
    if (!(key in cells)) throw new Error(`fixture cell key ${key} is not a profile field`);
    (cells as Record<string, unknown>)[key] = {
      value: f.value,
      status: f.status ?? "found",
      confidence: 0.9,
      evidence: f.evidence ?? (typeof f.value === "string" ? f.value : JSON.stringify(f.value)),
      source: "deck",
    };
  }
  return cells;
}

const dir = join(process.cwd(), "fixtures", "flow-fit");
const only = process.argv.slice(2);
const fixtures = readdirSync(dir)
  .filter((d) => !d.startsWith("."))
  .filter((d) => only.length === 0 || only.some((o) => d.startsWith(o)))
  .sort();

const scoreByFixture = new Map<string, number | null>();

for (const name of fixtures) {
  console.log(`\n=== ${name} ===`);
  const read = (f: string) => JSON.parse(readFileSync(join(dir, name, f), "utf8"));
  const profile = read("profile.json") as Record<string, FixtureProfileField>;
  const thesis = read("thesis.json") as { fields?: Record<string, unknown>; raw_thesis?: string };
  const expected = read("expected.json") as Expected;

  const cells = buildCells(profile);
  const fields = { ...emptyThesisFields(), ...(thesis.fields ?? {}) };
  const rawThesis = thesis.raw_thesis ?? "";

  try {
    let fit = await computeDealFit(cells, fields, rawThesis);
    let rationale: string | null = null;

    if (expected.run_critic) {
      const explained = await critiqueAndExplain(cells, { fields, rawThesis }, fit);
      rationale = explained.rationale;
      fit = { ...fit, ...explained };
    }

    scoreByFixture.set(name, fit.outcome.score);

    if (expected.status) {
      check(
        `status = ${expected.status}`,
        fit.outcome.status === expected.status,
        `got ${fit.outcome.status}`,
      );
    }
    if (expected.band_any_of) {
      check(
        `band in [${expected.band_any_of}]`,
        expected.band_any_of.includes(fit.outcome.band ?? ""),
        `got ${fit.outcome.band} (score ${fit.outcome.score})`,
      );
    }
    if (expected.score_range) {
      const [lo, hi] = expected.score_range;
      check(
        `score in [${lo}, ${hi}]`,
        fit.outcome.score != null && fit.outcome.score >= lo && fit.outcome.score <= hi,
        `got ${fit.outcome.score}`,
      );
    }
    const byKey = new Map(fit.dimensions.map((d) => [d.key, d]));
    for (const [key, want] of Object.entries(expected.verdicts ?? {})) {
      check(
        `${key} = ${want}`,
        byKey.get(key as never)?.verdict === want,
        `got ${byKey.get(key as never)?.verdict}`,
      );
    }
    for (const [key, wants] of Object.entries(expected.verdict_any_of ?? {})) {
      const got = byKey.get(key as never)?.verdict ?? "(absent)";
      check(`${key} in [${wants}]`, wants.includes(got), `got ${got}`);
    }
    for (const key of expected.abstentions ?? []) {
      const d = byKey.get(key as never);
      check(`${key} abstains`, d?.verdict === "unknown", `got ${d?.verdict}`);
      const wantReason = expected.abstention_reasons?.[key];
      if (wantReason)
        check(`${key} reason = ${wantReason}`, d?.reason === wantReason, `got ${d?.reason}`);
    }
    if (expected.conflicts_min != null) {
      check(
        `conflicts >= ${expected.conflicts_min}`,
        fit.antiThesis.conflicts.length >= expected.conflicts_min,
        `got ${fit.antiThesis.conflicts.length}`,
      );
    }
    if (expected.conflicts_max != null) {
      check(
        `conflicts <= ${expected.conflicts_max}`,
        fit.antiThesis.conflicts.length <= expected.conflicts_max,
        `got ${fit.antiThesis.conflicts.length} (${JSON.stringify(fit.antiThesis.conflicts)})`,
      );
    }
    if (expected.critic_conflict_resolution === "downgraded_or_flagged") {
      const downgraded = fit.antiThesis.conflicts.length === 0;
      const flagged =
        fit.antiThesis.possible.length > 0 || fit.dimensions.some((d) => d.needsReview);
      check("debatable conflict downgraded or flagged", downgraded || flagged);
    }
    if (expected.critic_conflict_resolution === "survives") {
      check("verified conflict survives the critic", fit.antiThesis.conflicts.length > 0);
    }
    if (expected.run_critic) {
      check("rationale produced", !!rationale && rationale.trim().length > 80);
      check("rationale has no em dash", !(rationale ?? "").includes("—"));
      check(
        "rationale has no decision language",
        !/we recommend|should invest|should pass/i.test(rationale ?? ""),
      );
    }
    if (expected.pass_note) {
      const note = await draftPassNote({
        senderName: "Jordan Vale",
        companyName: (cells.company_name.value as string) ?? "the company",
        workspaceName: "Crestline Ventures",
        dimensions: fit.dimensions,
      });
      const words = note.split(/\s+/).length;
      check("pass note under 170 words", words <= 170, `got ${words}`);
      check(
        "pass note clean",
        // Mirrors pass-note.ts BANNED_RE policy: machinery phrasing banned,
        // bare "AI"/"model" legal (legitimate VC vocabulary).
        !/\bscore|scoring|\bdecision\b|\b(?:our|an|the) AI\b|\bAI[- ](?:analysis|review|system|tool|generated|model|models)\b|\brecommend|algorithm|anti.thesis|[{}<>]/i.test(
          note,
        ) && !note.includes("—"),
        note,
      );
      check("pass note has the sign-off placeholder", note.includes("[Your name]"));
    }
    if (expected.score_equals_fixture) {
      const other = scoreByFixture.get(expected.score_equals_fixture);
      check(
        `score equals ${expected.score_equals_fixture}`,
        other !== undefined && fit.outcome.score === other,
        `got ${fit.outcome.score}, twin ${other}`,
      );
    }
  } catch (e) {
    check("fixture ran", false, e instanceof Error ? e.message : String(e));
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
