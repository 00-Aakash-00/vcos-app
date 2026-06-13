// Pure check (no model, no DB): pins the lpa-norms taxonomy to the DB CHECK
// list, the normalize/assess rubrics, the mathRelevant/lpScoped sets, the
// register policy (autoEnter is structurally FALSE), the MFN cross-check,
// and the version strings. Run: `pnpm dlx tsx scripts/quarter-norms-check.mts`.

import {
  EXTRACTION_GROUPS,
  LP_SCOPED_KEYS,
  LPA_NORMS_VERSION,
  MATH_RELEVANT_KEYS,
  TERM_DEFS,
  TERM_KEYS,
  type TermKey,
} from "../src/lib/quarter/lpa-norms.ts";
import {
  applyRegisterPolicy,
  missingMathTerms,
  REGISTER_POLICY_VERSION,
  type RegisterEntryFacts,
} from "../src/lib/quarter/policy.ts";
import { QC_MATH_VERSION } from "../src/lib/quarter/types.ts";

let pass = 0;
let fail = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

// ---- versions pinned --------------------------------------------------------
ok_("norms version pinned", LPA_NORMS_VERSION === "lpa-norms.2026-06", LPA_NORMS_VERSION);
ok_(
  "policy version pinned",
  REGISTER_POLICY_VERSION === "qc-register-policy.2026-06",
  REGISTER_POLICY_VERSION,
);
ok_("math version pinned", QC_MATH_VERSION === "qc-math.2026-06", QC_MATH_VERSION);

// ---- taxonomy agrees with the migration CHECK list --------------------------
const DB_CHECK_KEYS = [
  "management_fee_rate",
  "management_fee_step_down",
  "fee_offset",
  "organizational_expense_cap",
  "carried_interest_rate",
  "preferred_return_hurdle",
  "waterfall_type",
  "gp_catch_up",
  "clawback",
  "gp_commitment",
  "recycling",
  "investment_period",
  "fund_term",
  "successor_fund_restriction",
  "key_man_provision",
  "no_fault_divorce",
  "lpac",
  "indemnification_standard",
  "reporting_obligations",
  "valuation_policy",
  "mfn_clause",
  "side_letter_fee_break",
  "excuse_rights",
  "co_investment_rights",
];
ok_("24 term keys", TERM_KEYS.length === 24, String(TERM_KEYS.length));
ok_(
  "taxonomy matches the DB CHECK list exactly",
  JSON.stringify([...TERM_KEYS].sort()) === JSON.stringify([...DB_CHECK_KEYS].sort()),
  TERM_KEYS.filter((k) => !DB_CHECK_KEYS.includes(k)).join(",") ||
    DB_CHECK_KEYS.filter((k) => !(TERM_KEYS as readonly string[]).includes(k)).join(","),
);
ok_(
  "every key has a def with label/norm/bookRef",
  TERM_KEYS.every(
    (k) =>
      TERM_DEFS[k].label.length > 0 &&
      TERM_DEFS[k].norm.length > 0 &&
      TERM_DEFS[k].bookRef.includes("Venture Deals"),
  ),
);

// ---- mathRelevant / lpScoped sets pinned -------------------------------------
ok_(
  "mathRelevant set pinned",
  JSON.stringify([...MATH_RELEVANT_KEYS].sort()) ===
    JSON.stringify(
      [
        "management_fee_rate",
        "management_fee_step_down",
        "carried_interest_rate",
        "preferred_return_hurdle",
        "waterfall_type",
        "gp_catch_up",
        "recycling",
        "investment_period",
        "side_letter_fee_break",
      ].sort(),
    ),
  MATH_RELEVANT_KEYS.join(","),
);
ok_(
  "lpScoped set pinned",
  JSON.stringify([...LP_SCOPED_KEYS].sort()) ===
    JSON.stringify(
      [
        "mfn_clause",
        "side_letter_fee_break",
        "excuse_rights",
        "co_investment_rights",
        "reporting_obligations",
      ].sort(),
    ),
  LP_SCOPED_KEYS.join(","),
);
ok_(
  "extraction groups cover every key exactly once",
  EXTRACTION_GROUPS.flatMap((g) => g.keys).length === 24,
);

// ---- normalize: typed shapes, garbage dies -----------------------------------
const n = <K extends TermKey>(k: K, raw: unknown) => TERM_DEFS[k].normalize(raw);

ok_(
  "fee 2% committed normalizes",
  JSON.stringify(n("management_fee_rate", { pct: 2, basis: "committed" })) ===
    '{"pct":2,"basis":"committed"}',
);
ok_(
  "fee basis synonym 'Commitments' coerces",
  n("management_fee_rate", { pct: 2.5, basis: "aggregate Commitments" })?.basis === "committed",
);
ok_(
  "fee fraction 0.02 reads as 2%",
  n("management_fee_rate", { pct: 0.02, basis: "committed" })?.pct === 2,
);
ok_(
  "fee 200 (bps mistake) dies",
  n("management_fee_rate", { pct: 200, basis: "committed" }) === null,
);
ok_("fee without basis dies", n("management_fee_rate", { pct: 2 }) === null);

const sd = n("management_fee_step_down", {
  schedule: [{ from: "investment_period_end", pct: 1.5, basis: "invested" }],
});
ok_(
  "step-down to invested normalizes",
  sd?.schedule[0]?.pct === 1.5 && sd?.schedule[0]?.basis === "invested",
);
ok_(
  "step-down ISO date anchor allowed",
  n("management_fee_step_down", {
    schedule: [{ from: "2024-12-31", pct: 1.5, basis: "invested" }],
  }) !== null,
);
ok_(
  "step-down bad anchor dies",
  n("management_fee_step_down", { schedule: [{ from: "later", pct: 1.5, basis: "invested" }] }) ===
    null,
);
ok_("empty schedule dies", n("management_fee_step_down", { schedule: [] }) === null);

ok_("carry 20 normalizes", n("carried_interest_rate", { pct: 20 })?.pct === 20);
ok_("carry 0 dies", n("carried_interest_rate", { pct: 0 }) === null);
ok_("carry 60 dies", n("carried_interest_rate", { pct: 60 }) === null);

ok_(
  "hurdle 8 annual normalizes",
  JSON.stringify(n("preferred_return_hurdle", { pct: 8, compounding: "annual" })) ===
    '{"pct":8,"compounding":"annual"}',
);
ok_("hurdle without compounding dies", n("preferred_return_hurdle", { pct: 8 }) === null);

ok_(
  "waterfall european normalizes",
  n("waterfall_type", { kind: "european" })?.kind === "european",
);
ok_(
  "waterfall 'deal-by-deal' coerces to american",
  n("waterfall_type", { kind: "deal_by_deal" })?.kind === "american",
);
ok_(
  "waterfall 'whole fund' coerces to european",
  n("waterfall_type", { kind: "whole_fund" })?.kind === "european",
);

ok_(
  "clawback present+escrow normalizes",
  n("clawback", { present: true, interim: true, escrowPct: 30 })?.escrowPct === 30,
);
ok_(
  "recycling not permitted nulls cap",
  JSON.stringify(n("recycling", { permitted: false, capPctOfCommitments: 110 })) ===
    '{"permitted":false,"capPctOfCommitments":null,"windowYears":null}',
);
ok_(
  "recycling 110/24mo normalizes",
  n("recycling", { permitted: true, capPctOfCommitments: 110, windowYears: 2 })
    ?.capPctOfCommitments === 110,
);

ok_(
  "fee break 1.5 normalizes",
  n("side_letter_fee_break", { mgmtPctOverride: 1.5, carryPctOverride: null })?.mgmtPctOverride ===
    1.5,
);
ok_(
  "fee break ZERO (fee holiday) survives",
  n("side_letter_fee_break", { mgmtPctOverride: 0, carryPctOverride: null })?.mgmtPctOverride === 0,
);
ok_(
  "fee break with neither dies",
  n("side_letter_fee_break", { mgmtPctOverride: null, carryPctOverride: null }) === null,
);

ok_(
  "mfn normalizes",
  n("mfn_clause", { present: true, scope: "economic terms" })?.present === true,
);
ok_(
  "valuation ASC 820 coerces",
  n("valuation_policy", { standard: "ASC 820 fair value" })?.standard === "asc_820",
);
ok_(
  "reporting 60/120 normalizes",
  n("reporting_obligations", {
    quarterlyDeadlineDays: 60,
    annualAuditedDeadlineDays: 120,
    k1Deadline: "March 15",
  })?.quarterlyDeadlineDays === 60,
);
ok_("reporting all-null dies", n("reporting_obligations", {}) === null);
ok_(
  "investment period 4y normalizes",
  n("investment_period", { years: 4, extensions: "two one-year extensions" })?.years === 4,
);
ok_("gp commitment pct-only normalizes", n("gp_commitment", { pct: 2, usd: null })?.pct === 2);

// ---- assess: deterministic severities ----------------------------------------
const sev = <K extends TermKey>(
  k: K,
  v: NonNullable<ReturnType<(typeof TERM_DEFS)[K]["normalize"]>>,
) =>
  // biome-ignore lint/suspicious/noExplicitAny: test harness narrows per key
  TERM_DEFS[k].assess(v as any).severity;

ok_("2/20 committed is ok", sev("management_fee_rate", { pct: 2, basis: "committed" }) === "ok");
ok_("2.5% fee is ok", sev("management_fee_rate", { pct: 2.5, basis: "committed" }) === "ok");
ok_("3% fee is caution", sev("management_fee_rate", { pct: 3, basis: "committed" }) === "caution");
ok_(
  "4% fee is red flag",
  sev("management_fee_rate", { pct: 4, basis: "committed" }) === "red_flag",
);
ok_("fee on NAV is caution", sev("management_fee_rate", { pct: 2, basis: "nav" }) === "caution");
ok_("20% carry is ok", sev("carried_interest_rate", { pct: 20 }) === "ok");
ok_("25% carry is info (premium)", sev("carried_interest_rate", { pct: 25 }) === "info");
ok_("35% carry is red flag", sev("carried_interest_rate", { pct: 35 }) === "red_flag");
ok_("8% hurdle is ok", sev("preferred_return_hurdle", { pct: 8, compounding: "annual" }) === "ok");
ok_(
  "12% hurdle is caution",
  sev("preferred_return_hurdle", { pct: 12, compounding: "annual" }) === "caution",
);
ok_("european waterfall is ok", sev("waterfall_type", { kind: "european" }) === "ok");
ok_(
  "american waterfall is caution (recorded, not modeled)",
  sev("waterfall_type", { kind: "american" }) === "caution",
);
ok_(
  "no clawback is red flag",
  sev("clawback", { present: false, interim: false, escrowPct: null }) === "red_flag",
);
ok_(
  "clawback with interim is ok",
  sev("clawback", { present: true, interim: true, escrowPct: 30 }) === "ok",
);
ok_(
  "uncapped recycling is caution",
  sev("recycling", { permitted: true, capPctOfCommitments: null, windowYears: null }) === "caution",
);
ok_(
  "recycling at 110% is ok",
  sev("recycling", { permitted: true, capPctOfCommitments: 110, windowYears: 2 }) === "ok",
);
ok_("thin GP commit is caution", sev("gp_commitment", { pct: 0.5, usd: null }) === "caution");
ok_("missing fee is red flag", TERM_DEFS.management_fee_rate.missingSeverity === "red_flag");
ok_("missing carry is red flag", TERM_DEFS.carried_interest_rate.missingSeverity === "red_flag");
ok_("missing clawback is caution", TERM_DEFS.clawback.missingSeverity === "caution");
ok_(
  "MFN present is info with a manual-review note",
  TERM_DEFS.mfn_clause
    .assess({ present: true, scope: "economics" })
    .note.toLowerCase()
    .includes("review"),
);

// ---- register policy: autoEnter is structurally false -------------------------
const facts = (over: Partial<RegisterEntryFacts>): RegisterEntryFacts => ({
  termKey: "management_fee_rate",
  lpId: null,
  voteCount: 3,
  passCount: 3,
  grounded: true,
  severity: "ok",
  ...over,
});

const cleanest = applyRegisterPolicy(facts({}), [facts({})]);
ok_("a unanimous, grounded, ok term STILL queues", cleanest.autoEnter === false);
ok_(
  "clean term gets the standing reason",
  cleanest.reviewReason.includes("waits for your confirmation"),
);

const split = applyRegisterPolicy(facts({ voteCount: 2, passCount: 3 }), []);
ok_("split vote reason", split.reviewReason.includes("disagreed"));
ok_("split vote outranks clean", split.priority < cleanest.priority);

const singleton = applyRegisterPolicy(facts({ voteCount: 1, passCount: 3 }), []);
ok_("singleton reason", singleton.reviewReason.includes("one reading"));

const ungrounded = applyRegisterPolicy(facts({ grounded: false }), []);
ok_("ungrounded is priority zero", ungrounded.priority === 0);
ok_("ungrounded reason", ungrounded.reviewReason.includes("pinned to the document"));

const redFlagged = applyRegisterPolicy(facts({ severity: "red_flag" }), []);
ok_("red flag surfaces early", redFlagged.priority <= 5);

// MFN cross-check: holder and break on DIFFERENT LPs flag each other.
const mfnEntry = facts({ termKey: "mfn_clause", lpId: "lp-a", severity: "info" });
const breakEntry = facts({ termKey: "side_letter_fee_break", lpId: "lp-b", severity: "info" });
const all = [mfnEntry, breakEntry];
ok_(
  "MFN holder flagged when a fee break exists elsewhere",
  applyRegisterPolicy(mfnEntry, all).reviewReason.includes("propagate"),
);
ok_(
  "fee break flagged when an MFN exists elsewhere",
  applyRegisterPolicy(breakEntry, all).reviewReason.includes("propagate"),
);
const sameLp = [
  facts({ termKey: "mfn_clause", lpId: "lp-a" }),
  facts({ termKey: "side_letter_fee_break", lpId: "lp-a" }),
];
ok_(
  "no cross-flag when MFN and break sit on the SAME LP",
  !applyRegisterPolicy(sameLp[0], sameLp).reviewReason.includes("propagate"),
);

// ---- assembly gate ------------------------------------------------------------
ok_(
  "missing math terms lists the three required",
  JSON.stringify(missingMathTerms([])) ===
    '["management_fee_rate","carried_interest_rate","waterfall_type"]',
);
ok_(
  "gate clears with the three confirmed",
  missingMathTerms(["management_fee_rate", "carried_interest_rate", "waterfall_type"]).length === 0,
);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
