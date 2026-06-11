// Deterministic checks of the Terms Studio norms module: every clause's
// normalize() and assess() rubric verified against the Venture Deals digest
// rows, plus the vcDefault self-play invariant (no VCOS draft default may ever
// assess worse than `info`). Run: `pnpm dlx tsx scripts/terms-norms-check.mts`.

const { CLAUSES, CORE_ECONOMICS_KEYS, NORMS_VERSION, clauseDef } = await import(
  "../src/lib/terms/norms.ts"
);
const { CLAUSE_KEYS } = await import("../src/lib/terms/types.ts");

let pass = 0;
let fail = 0;
function check(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(
    `${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`,
  );
  ok ? pass++ : fail++;
}

function sev(key: string, raw: unknown): string | null {
  const d = clauseDef(key as never) as {
    normalize: (r: unknown) => unknown;
    assess: (n: unknown) => { severity: string; walkAway: boolean };
  };
  const n = d.normalize(raw);
  if (n === null) return null;
  const a = d.assess(n);
  return a.walkAway ? `${a.severity}+walk` : a.severity;
}

// ---- catalog shape ----------------------------------------------------------
check("25 clauses in catalog", CLAUSES.length, 25);
check("catalog keys match taxonomy", CLAUSES.map((c) => c.key).sort(), [...CLAUSE_KEYS].sort());
check("norms version", NORMS_VERSION, "venture-deals.2026-06");
check(
  "core economics subset",
  CORE_ECONOMICS_KEYS.every((k) => (CLAUSE_KEYS as readonly string[]).includes(k)),
  true,
);

// ---- economics rubrics ------------------------------------------------------
check("1x preference = Standard", sev("liquidation_preference_multiple", { multiple: 1 }), "ok");
check(
  "2x preference = Negotiate",
  sev("liquidation_preference_multiple", { multiple: 2 }),
  "caution",
);
check(
  "2.5x preference = Red flag",
  sev("liquidation_preference_multiple", { multiple: 2.5 }),
  "red_flag",
);
check(
  "3.5x preference = Consider walking",
  sev("liquidation_preference_multiple", { multiple: 3.5 }),
  "red_flag+walk",
);
check(
  "preference unit confusion rejected",
  sev("liquidation_preference_multiple", { multiple: 2_500_000 }),
  null,
);

check("non-participating = Standard", sev("participation", { kind: "non-participating" }), "ok");
check(
  "capped participating = Negotiate",
  sev("participation", { kind: "participating with cap" }),
  "caution",
);
check(
  "uncapped participating = Red flag",
  sev("participation", { kind: "fully participating" }),
  "red_flag",
);

check("BBWA = Standard", sev("anti_dilution_type", { kind: "broad-based weighted average" }), "ok");
check("narrow WA = Worth knowing", sev("anti_dilution_type", { kind: "narrow-based" }), "info");
check("full ratchet = Red flag", sev("anti_dilution_type", { kind: "full ratchet" }), "red_flag");

check("15% pool = Standard", sev("option_pool", { pct: 15 }), "ok");
check("22% pool = Negotiate", sev("option_pool", { pct: 22 }), "caution");
check("30% pool = Red flag", sev("option_pool", { pct: 30 }), "red_flag");
check("0.15 fraction tolerated", sev("option_pool", { pct: 0.15 }), "ok");

check(
  "cumulative dividends = Negotiate",
  sev("dividends", { pct: 8, cumulative: true }),
  "caution",
);
check("6% non-cumulative = Standard", sev("dividends", { pct: 6, cumulative: false }), "ok");

// ---- control rubrics --------------------------------------------------------
check(
  "balanced 5-seat board = Standard",
  sev("board_composition", { founders: 2, investors: 2, independents: 1 }),
  "ok",
);
check(
  "investor-majority board = Negotiate",
  sev("board_composition", { founders: 1, investors: 3, independents: 1 }),
  "caution",
);
check(
  "9-seat board = Negotiate",
  sev("board_composition", { founders: 4, investors: 4, independents: 1 }),
  "caution",
);
check(
  "per-series veto = Negotiate",
  sev("protective_provisions", { items: [], voting: "series by series" }),
  "caution",
);
check("single trigger = Worth knowing", sev("acceleration", { kind: "single trigger" }), "info");
check(
  "double trigger = Standard",
  sev("acceleration", { kind: "double trigger", extraMonths: 12 }),
  "ok",
);

// ---- other rubrics ----------------------------------------------------------
check(
  "plain year-5 redemption = Negotiate",
  sev("redemption_rights", { present: true, startYear: 5, adverseChangeTrigger: false }),
  "caution",
);
check(
  "adverse-change redemption = Consider walking",
  sev("redemption_rights", { present: true, startYear: 6, adverseChangeTrigger: true }),
  "red_flag+walk",
);
check(
  "year-3 redemption = Consider walking",
  sev("redemption_rights", { present: true, startYear: 3, adverseChangeTrigger: false }),
  "red_flag+walk",
);
check("no redemption = Standard", sev("redemption_rights", { present: false }), "ok");
check(
  "registration rights hardwired info",
  sev("registration_rights", { demand: true, piggyback: true, s3: true }),
  "info",
);
check(
  "post-signature IC approval = Red flag",
  sev("conditions_precedent", { items: ["docs"], icApprovalAfterSignature: true }),
  "red_flag",
);
check("45-day no-shop = Standard", sev("no_shop", { days: 45 }), "ok");
check("90-day no-shop = Negotiate", sev("no_shop", { days: 90 }), "caution");
check("uncapped legal fees = Negotiate", sev("legal_fees", { capUsd: null }), "caution");
check("$30k legal cap = Standard", sev("legal_fees", { capUsd: 30000 }), "ok");

// ---- vcDefault self-play invariant -------------------------------------------
// No VCOS drafting default may assess worse than `info`, and never walkAway.
for (const c of CLAUSES) {
  if (c.vcDefault === null) continue;
  const a = (c.assess as (n: unknown) => { severity: string; walkAway: boolean })(c.vcDefault);
  const okSev = a.severity === "ok" || a.severity === "info";
  check(`vcDefault clean: ${c.key}`, okSev && !a.walkAway, true);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
