// The versioned LPA-norms module: the ONLY source of "what is market
// standard" for fund terms in Quarter Close. Every norm statement, severity
// rubric, and normalized shape is transcribed from Venture Deals (Feld &
// Mendelson, Ch. 10 "How Venture Capital Funds Work" unless noted); model
// knowledge never invents a benchmark, and severity is never an LLM output.
// UI surfaces render the provenance line plus LPA_NORMS_VERSION.

import { coerceBool, coercePct, coerceText, coerceUsd } from "@/lib/terms/coerce";

export const LPA_NORMS_VERSION = "lpa-norms.2026-06";

export const TERM_KEYS = [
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
] as const;

export type TermKey = (typeof TERM_KEYS)[number];

export type TermGroup =
  | "economics"
  | "carry"
  | "capital"
  | "governance"
  | "reporting"
  | "side_letter";

export type TermSeverity = "ok" | "info" | "caution" | "red_flag";

export interface TermAssessment {
  severity: TermSeverity;
  note: string;
}

export type FeeBasis = "committed" | "invested" | "net_invested" | "nav";

export interface NormalizedTerms {
  management_fee_rate: { pct: number; basis: FeeBasis };
  management_fee_step_down: {
    schedule: { from: "investment_period_end" | string; pct: number; basis: FeeBasis }[];
  };
  fee_offset: { pct: number };
  organizational_expense_cap: { usd: number };
  carried_interest_rate: { pct: number };
  preferred_return_hurdle: { pct: number; compounding: "annual" | "cumulative" | "none" };
  waterfall_type: { kind: "european" | "american" | "hybrid" };
  gp_catch_up: { present: boolean; pct: number | null };
  clawback: { present: boolean; interim: boolean; escrowPct: number | null };
  gp_commitment: { pct: number | null; usd: number | null };
  recycling: { permitted: boolean; capPctOfCommitments: number | null; windowYears: number | null };
  investment_period: { years: number; extensions: string | null };
  fund_term: { years: number; extensions: string | null };
  successor_fund_restriction: { present: boolean };
  key_man_provision: { present: boolean; consequence: "suspension" | "termination" | null };
  no_fault_divorce: { thresholdPct: number | null };
  lpac: { present: boolean; size: number | null };
  indemnification_standard: { text: string };
  reporting_obligations: {
    quarterlyDeadlineDays: number | null;
    annualAuditedDeadlineDays: number | null;
    k1Deadline: string | null;
  };
  valuation_policy: { standard: "asc_820" | "ipev" | "other" };
  mfn_clause: { present: boolean; scope: string | null };
  side_letter_fee_break: { mgmtPctOverride: number | null; carryPctOverride: number | null };
  excuse_rights: { present: boolean };
  co_investment_rights: { present: boolean };
}

export type NormalizedTerm<K extends TermKey = TermKey> = NormalizedTerms[K];

export interface TermDef<K extends TermKey = TermKey> {
  key: K;
  label: string;
  group: TermGroup;
  /** Does the E2B fund math consume it? Confirmation of every mathRelevant
   *  term gates assembly. */
  mathRelevant: boolean;
  /** May appear in a side letter scoped to one LP. */
  lpScoped: boolean;
  /** One-line market-standard statement (rendered with provenance). */
  norm: string;
  /** Venture Deals grounding (chapter/topic). */
  bookRef: string;
  /** One-line plain-English definition for register cards. */
  explainSeed: string;
  /** Severity when the document does not address this term at all. */
  missingSeverity: TermSeverity;
  normalize: (raw: unknown) => NormalizedTerms[K] | null;
  assess: (n: NormalizedTerms[K]) => TermAssessment;
}

const ok = (note: string): TermAssessment => ({ severity: "ok", note });
const info = (note: string): TermAssessment => ({ severity: "info", note });
const caution = (note: string): TermAssessment => ({ severity: "caution", note });
const redFlag = (note: string): TermAssessment => ({ severity: "red_flag", note });

const obj = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};

// coercePct(null) would read Number(null) = 0 as a real 0%; explicit nulls
// must stay null (a 0% fee break is expressed as the NUMBER 0, never null).
const pctOrNull = (raw: unknown, max?: number): number | null =>
  raw === null || raw === undefined ? null : coercePct(raw, max);

const FEE_BASES: FeeBasis[] = ["committed", "invested", "net_invested", "nav"];
const coerceBasis = (raw: unknown): FeeBasis | null => {
  const t =
    coerceText(raw)
      ?.toLowerCase()
      .replace(/[\s-]+/g, "_") ?? null;
  if (!t) return null;
  if (FEE_BASES.includes(t as FeeBasis)) return t as FeeBasis;
  if (t.includes("commit")) return "committed";
  if (t.includes("net")) return "net_invested";
  if (t.includes("invest") || t.includes("cost")) return "invested";
  if (t.includes("nav") || t.includes("asset")) return "nav";
  return null;
};

const coerceYears = (raw: unknown): number | null => {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 20) return null;
  return Math.round(n * 2) / 2; // half-year granularity
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function defs(): { [K in TermKey]: TermDef<K> } {
  return {
    management_fee_rate: {
      key: "management_fee_rate",
      label: "Management fee",
      group: "economics",
      mathRelevant: true,
      lpScoped: false,
      norm: "1.5% to 2.5% per year, on committed capital during the investment period.",
      bookRef: "Venture Deals Ch. 10, fund economics: management fees",
      explainSeed:
        "The annual fee the fund pays the management company, usually on committed capital.",
      missingSeverity: "red_flag",
      normalize: (raw) => {
        const o = obj(raw);
        const pct = coercePct(o.pct, 10);
        const basis = coerceBasis(o.basis);
        if (pct === null || basis === null) return null;
        return { pct, basis };
      },
      assess: (n) => {
        if (n.pct > 3.5)
          return redFlag(`A ${n.pct}% fee is far above the 1.5% to 2.5% band the book describes.`);
        if (n.pct > 2.5) return caution(`${n.pct}% sits above the typical 1.5% to 2.5% band.`);
        if (n.pct < 1) return info(`${n.pct}% is unusually low; check the basis and any offsets.`);
        if (n.basis === "nav")
          return caution("A fee on NAV grows with the marks; committed or invested is the norm.");
        return ok(`${n.pct}% on ${n.basis.replace("_", " ")} capital is inside the standard band.`);
      },
    },
    management_fee_step_down: {
      key: "management_fee_step_down",
      label: "Fee step-down",
      group: "economics",
      mathRelevant: true,
      lpScoped: false,
      norm: "After the investment period, the fee steps down and the basis shifts to invested capital.",
      bookRef: "Venture Deals Ch. 10, fee step-downs after the commitment period",
      explainSeed: "How the fee falls once the fund stops making new investments.",
      missingSeverity: "caution",
      normalize: (raw) => {
        const o = obj(raw);
        const list = Array.isArray(o.schedule) ? o.schedule : [];
        const schedule: NormalizedTerms["management_fee_step_down"]["schedule"] = [];
        for (const entry of list.slice(0, 6)) {
          const e = obj(entry);
          const pct = coercePct(e.pct, 10);
          const basis = coerceBasis(e.basis);
          const fromRaw = coerceText(e.from);
          const from =
            fromRaw === "investment_period_end"
              ? ("investment_period_end" as const)
              : fromRaw && ISO_DATE.test(fromRaw)
                ? fromRaw
                : null;
          // A malformed tier voids the whole schedule: keeping the valid tiers
          // would silently drop the intended invested-basis tier and let the
          // math pick a wrong basis (e.g. a leading committed tier). Null here
          // marks the term missing + needs-review, so the partner decides.
          if (pct === null || basis === null || from === null) return null;
          schedule.push({ from, pct, basis });
        }
        if (schedule.length === 0) return null;
        return { schedule };
      },
      assess: (n) => {
        const first = n.schedule[0];
        if (!first) return caution("The step-down schedule could not be read.");
        if (first.basis === "committed") {
          return caution(
            "The fee steps down but stays on committed capital; invested capital is the norm.",
          );
        }
        return ok(
          `Steps to ${first.pct}% on ${first.basis.replace("_", " ")} capital, the standard shape.`,
        );
      },
    },
    fee_offset: {
      key: "fee_offset",
      label: "Fee offsets",
      group: "economics",
      mathRelevant: false,
      lpScoped: false,
      norm: "Monitoring and transaction fees offset 100% against the management fee.",
      bookRef: "Venture Deals Ch. 10, fee offsets",
      explainSeed:
        "How much of any extra GP fees from portfolio companies reduces the management fee.",
      missingSeverity: "info",
      normalize: (raw) => {
        const pct = coercePct(obj(raw).pct, 100);
        if (pct === null) return null;
        return { pct };
      },
      assess: (n) => {
        if (n.pct >= 100)
          return ok("Full offset; portfolio fees reduce the management fee dollar for dollar.");
        if (n.pct >= 80) return info(`${n.pct}% offset; full offset is the modern norm.`);
        return caution(`Only ${n.pct}% of portfolio fees offset the management fee.`);
      },
    },
    organizational_expense_cap: {
      key: "organizational_expense_cap",
      label: "Organizational expense cap",
      group: "economics",
      mathRelevant: false,
      lpScoped: false,
      norm: "Fund formation costs are capped, commonly in the high six figures for a venture fund.",
      bookRef: "Venture Deals Ch. 10, fund expenses",
      explainSeed: "The ceiling on formation costs the fund (not the GP) bears.",
      missingSeverity: "info",
      normalize: (raw) => {
        const usd = coerceUsd(obj(raw).usd);
        if (usd === null) return null;
        return { usd };
      },
      assess: (n) => {
        if (n.usd > 2_500_000)
          return caution("An organizational cap above $2.5M is unusually high for a venture fund.");
        return ok("Formation costs are capped.");
      },
    },
    carried_interest_rate: {
      key: "carried_interest_rate",
      label: "Carried interest",
      group: "carry",
      mathRelevant: true,
      lpScoped: false,
      norm: "20% carry is the standard; premium franchises reach 25% to 30%.",
      bookRef: "Venture Deals Ch. 10, carried interest",
      explainSeed: "The GP share of fund profits.",
      missingSeverity: "red_flag",
      normalize: (raw) => {
        const pct = coercePct(obj(raw).pct, 50);
        if (pct === null || pct === 0) return null;
        return { pct };
      },
      assess: (n) => {
        if (n.pct > 30)
          return redFlag(`${n.pct}% carry is above even the premium 25% to 30% band.`);
        if (n.pct > 20)
          return info(`${n.pct}% is premium carry; the book reserves it for top franchises.`);
        return ok(`${n.pct}% is the standard carry.`);
      },
    },
    preferred_return_hurdle: {
      key: "preferred_return_hurdle",
      label: "Preferred return",
      group: "carry",
      mathRelevant: true,
      lpScoped: false,
      norm: "Venture funds often carry no hurdle; where present, 8% is the common rate.",
      bookRef: "Venture Deals Ch. 10, preferred return / hurdle rate",
      explainSeed: "The return LPs earn before any carry accrues.",
      missingSeverity: "info",
      normalize: (raw) => {
        const o = obj(raw);
        const pct = coercePct(o.pct, 20);
        const t = coerceText(o.compounding)?.toLowerCase() ?? null;
        const compounding = t === "annual" || t === "cumulative" || t === "none" ? t : null;
        if (pct === null || compounding === null) return null;
        return { pct, compounding };
      },
      assess: (n) => {
        if (n.pct > 10) return caution(`A ${n.pct}% hurdle is above the common 8%.`);
        return ok(
          `${n.pct}% preferred return, ${n.compounding === "none" ? "simple" : n.compounding} compounding.`,
        );
      },
    },
    waterfall_type: {
      key: "waterfall_type",
      label: "Waterfall",
      group: "carry",
      mathRelevant: true,
      lpScoped: false,
      norm: "European (whole-fund) carry: LPs get all capital back before the GP sees carry.",
      bookRef: "Venture Deals Ch. 10, distribution waterfalls and clawbacks",
      explainSeed: "Whether carry is figured across the whole fund or deal by deal.",
      missingSeverity: "caution",
      normalize: (raw) => {
        const t = coerceText(obj(raw).kind)?.toLowerCase() ?? null;
        if (t === "european" || t === "american" || t === "hybrid") return { kind: t };
        if (t?.includes("whole") || t?.includes("fund_as_a_whole")) return { kind: "european" };
        if (t?.includes("deal")) return { kind: "american" };
        return null;
      },
      assess: (n) => {
        if (n.kind === "european") return ok("Whole-fund carry, the LP-friendly standard.");
        if (n.kind === "american")
          return caution(
            "Deal-by-deal carry pays the GP before the fund is whole; Quarter Close records it but does not model it.",
          );
        return caution("A hybrid waterfall; Quarter Close records it but does not model it.");
      },
    },
    gp_catch_up: {
      key: "gp_catch_up",
      label: "GP catch-up",
      group: "carry",
      mathRelevant: true,
      lpScoped: false,
      norm: "Where a hurdle exists, a 100% catch-up usually follows it.",
      bookRef: "Venture Deals Ch. 10, preferred return mechanics",
      explainSeed: "After the hurdle, the share of profits the GP takes until carry catches up.",
      missingSeverity: "info",
      normalize: (raw) => {
        const o = obj(raw);
        const present = coerceBool(o.present);
        if (present === null) return null;
        const pct = present ? coercePct(o.pct, 100) : null;
        return { present, pct };
      },
      assess: (n) =>
        n.present
          ? info(`Catch-up at ${n.pct ?? 100}% after the hurdle.`)
          : ok("No catch-up; carry runs only above the hurdle."),
    },
    clawback: {
      key: "clawback",
      label: "Clawback",
      group: "carry",
      mathRelevant: false,
      lpScoped: false,
      norm: "A clawback returns over-distributed carry, ideally with interim true-ups and an escrow.",
      bookRef: "Venture Deals Ch. 10, clawback",
      explainSeed:
        "The LP right to recover carry the GP took early if the fund underperforms later.",
      missingSeverity: "caution",
      normalize: (raw) => {
        const o = obj(raw);
        const present = coerceBool(o.present);
        if (present === null) return null;
        return {
          present,
          interim: coerceBool(o.interim) ?? false,
          escrowPct: coercePct(o.escrowPct, 100),
        };
      },
      assess: (n) => {
        if (!n.present) return redFlag("No clawback; over-distributed carry never comes back.");
        if (!n.interim && n.escrowPct === null)
          return info(
            "Clawback exists but with no interim true-up or escrow; recovery waits for wind-down.",
          );
        return ok("Clawback with interim protection.");
      },
    },
    gp_commitment: {
      key: "gp_commitment",
      label: "GP commitment",
      group: "capital",
      mathRelevant: false,
      lpScoped: false,
      norm: "GPs commit 1% to 5% of the fund alongside LPs.",
      bookRef: "Venture Deals Ch. 10, GP commitment",
      explainSeed: "The GP's own money in the fund, aligning incentives.",
      missingSeverity: "caution",
      normalize: (raw) => {
        const o = obj(raw);
        const pct = pctOrNull(o.pct, 25);
        const usd = o.usd === null || o.usd === undefined ? null : coerceUsd(o.usd);
        if (pct === null && usd === null) return null;
        return { pct, usd };
      },
      assess: (n) => {
        if (n.pct !== null && n.pct < 1)
          return caution(`A ${n.pct}% GP commitment is thin alignment.`);
        return ok("The GP has real money in the fund.");
      },
    },
    recycling: {
      key: "recycling",
      label: "Recycling",
      group: "capital",
      mathRelevant: true,
      lpScoped: false,
      norm: "Recycling, where permitted, is capped (commonly 100% to 120% of commitments) and time-boxed.",
      bookRef: "Venture Deals Ch. 10, reinvestment of proceeds",
      explainSeed: "Whether early proceeds can be reinvested instead of distributed.",
      missingSeverity: "info",
      normalize: (raw) => {
        const o = obj(raw);
        const permitted = coerceBool(o.permitted);
        if (permitted === null) return null;
        if (!permitted) return { permitted, capPctOfCommitments: null, windowYears: null };
        return {
          permitted,
          capPctOfCommitments: coercePct(o.capPctOfCommitments, 200),
          windowYears: coerceYears(o.windowYears),
        };
      },
      assess: (n) => {
        if (!n.permitted) return ok("No recycling; proceeds distribute.");
        if (n.capPctOfCommitments === null) return caution("Recycling with no stated cap.");
        if (n.capPctOfCommitments > 120)
          return caution(`A ${n.capPctOfCommitments}% recycling cap is generous.`);
        return ok(`Recycling capped at ${n.capPctOfCommitments}% of commitments.`);
      },
    },
    investment_period: {
      key: "investment_period",
      label: "Investment period",
      group: "capital",
      mathRelevant: true,
      lpScoped: false,
      norm: "Three to five years of new investing, with GP extensions.",
      bookRef: "Venture Deals Ch. 10, investment period",
      explainSeed:
        "How long the fund makes new investments; the fee clock often steps down at its end.",
      missingSeverity: "caution",
      normalize: (raw) => {
        const o = obj(raw);
        const years = coerceYears(o.years);
        if (years === null) return null;
        return { years, extensions: coerceText(o.extensions) };
      },
      assess: (n) =>
        n.years > 5
          ? info(`${n.years} years is on the long side.`)
          : ok(`${n.years} years of new investing.`),
    },
    fund_term: {
      key: "fund_term",
      label: "Fund term",
      group: "capital",
      mathRelevant: false,
      lpScoped: false,
      norm: "Ten years plus one-to-two one-year extensions.",
      bookRef: "Venture Deals Ch. 10, fund life",
      explainSeed: "The fund's legal life before wind-down.",
      missingSeverity: "caution",
      normalize: (raw) => {
        const o = obj(raw);
        const years = coerceYears(o.years);
        if (years === null) return null;
        return { years, extensions: coerceText(o.extensions) };
      },
      assess: (n) =>
        n.years > 12 ? caution(`${n.years} years is a long lockup.`) : ok(`${n.years}-year term.`),
    },
    successor_fund_restriction: {
      key: "successor_fund_restriction",
      label: "Successor fund restriction",
      group: "governance",
      mathRelevant: false,
      lpScoped: false,
      norm: "The GP may not raise the next fund until this one is mostly deployed.",
      bookRef: "Venture Deals Ch. 10, successor funds",
      explainSeed: "Keeps the GP's attention on this fund before raising the next one.",
      missingSeverity: "info",
      normalize: (raw) => {
        const present = coerceBool(obj(raw).present);
        if (present === null) return null;
        return { present };
      },
      assess: (n) =>
        n.present
          ? ok("Restricted until this fund is substantially invested.")
          : info("No successor restriction."),
    },
    key_man_provision: {
      key: "key_man_provision",
      label: "Key person provision",
      group: "governance",
      mathRelevant: false,
      lpScoped: false,
      norm: "If named principals leave, new investing suspends until LPs decide.",
      bookRef: "Venture Deals Ch. 10, key person clauses",
      explainSeed: "What happens to the fund if the people LPs backed stop showing up.",
      missingSeverity: "caution",
      normalize: (raw) => {
        const o = obj(raw);
        const present = coerceBool(o.present);
        if (present === null) return null;
        const t = coerceText(o.consequence)?.toLowerCase() ?? null;
        const consequence = t === "suspension" || t === "termination" ? t : null;
        return { present, consequence };
      },
      assess: (n) =>
        n.present
          ? ok(`Key person protection with ${n.consequence ?? "a stated"} consequence.`)
          : caution("No key person protection."),
    },
    no_fault_divorce: {
      key: "no_fault_divorce",
      label: "No-fault divorce",
      group: "governance",
      mathRelevant: false,
      lpScoped: false,
      norm: "A supermajority of LPs (commonly 66% to 80%) can wind the fund down without cause.",
      bookRef: "Venture Deals Ch. 10, LP remedies",
      explainSeed: "The LP escape hatch: end the fund by supermajority vote.",
      missingSeverity: "info",
      normalize: (raw) => {
        const thresholdPct = pctOrNull(obj(raw).thresholdPct, 100);
        return { thresholdPct };
      },
      assess: (n) =>
        n.thresholdPct === null
          ? info("A no-fault divorce clause with an unstated threshold.")
          : ok(`No-fault divorce at ${n.thresholdPct}% in interest.`),
    },
    lpac: {
      key: "lpac",
      label: "LP advisory committee",
      group: "governance",
      mathRelevant: false,
      lpScoped: false,
      norm: "An LPAC of the larger LPs reviews conflicts and valuations.",
      bookRef: "Venture Deals Ch. 10, LP advisory committees",
      explainSeed: "The standing committee of LPs the GP consults on conflicts.",
      missingSeverity: "info",
      normalize: (raw) => {
        const o = obj(raw);
        const present = coerceBool(o.present);
        if (present === null) return null;
        const sizeRaw = typeof o.size === "number" ? o.size : Number(o.size);
        const size = Number.isInteger(sizeRaw) && sizeRaw > 0 && sizeRaw <= 25 ? sizeRaw : null;
        return { present, size };
      },
      assess: (n) => (n.present ? ok(`LPAC${n.size ? ` of ${n.size}` : ""}.`) : info("No LPAC.")),
    },
    indemnification_standard: {
      key: "indemnification_standard",
      label: "Indemnification",
      group: "governance",
      mathRelevant: false,
      lpScoped: false,
      norm: "The fund indemnifies the GP except for gross negligence, fraud, or willful misconduct.",
      bookRef: "Venture Deals Ch. 10, GP liability",
      explainSeed: "When the fund covers the GP's legal exposure, and when it does not.",
      missingSeverity: "info",
      normalize: (raw) => {
        const text = coerceText(obj(raw).text);
        if (!text) return null;
        return { text: text.slice(0, 300) };
      },
      assess: () => info("Descriptive; counsel reads the carve-outs."),
    },
    reporting_obligations: {
      key: "reporting_obligations",
      label: "Reporting obligations",
      group: "reporting",
      mathRelevant: false,
      lpScoped: true,
      norm: "Quarterly unaudited reports within 45 to 60 days; audited annuals within 90 to 120; K-1s by tax season.",
      bookRef: "Venture Deals Ch. 10, reporting to LPs",
      explainSeed: "What the fund owes LPs each quarter and year, and by when.",
      missingSeverity: "caution",
      normalize: (raw) => {
        const o = obj(raw);
        const days = (v: unknown) => {
          const n = typeof v === "number" ? v : Number(v);
          return Number.isFinite(n) && n >= 5 && n <= 365 ? Math.round(n) : null;
        };
        const out = {
          quarterlyDeadlineDays: days(o.quarterlyDeadlineDays),
          annualAuditedDeadlineDays: days(o.annualAuditedDeadlineDays),
          k1Deadline: coerceText(o.k1Deadline),
        };
        if (
          out.quarterlyDeadlineDays === null &&
          out.annualAuditedDeadlineDays === null &&
          out.k1Deadline === null
        ) {
          return null;
        }
        return out;
      },
      assess: (n) => {
        if (n.quarterlyDeadlineDays !== null && n.quarterlyDeadlineDays > 90) {
          return caution(`${n.quarterlyDeadlineDays} days for quarterly reports is slow.`);
        }
        return ok("Standard reporting clock.");
      },
    },
    valuation_policy: {
      key: "valuation_policy",
      label: "Valuation policy",
      group: "reporting",
      mathRelevant: false,
      lpScoped: false,
      norm: "Fair value under ASC 820 (or IPEV), applied consistently.",
      bookRef: "Venture Deals Ch. 10, valuations and reporting",
      explainSeed: "The standard the fund marks positions under.",
      missingSeverity: "info",
      normalize: (raw) => {
        const t =
          coerceText(obj(raw).standard)
            ?.toLowerCase()
            .replace(/[\s-]+/g, "_") ?? null;
        if (!t) return null;
        if (t.includes("820") || t.includes("asc")) return { standard: "asc_820" };
        if (t.includes("ipev")) return { standard: "ipev" };
        return { standard: "other" };
      },
      assess: (n) =>
        n.standard === "other"
          ? info("A non-standard valuation policy; read it closely.")
          : ok("A recognized fair-value standard."),
    },
    mfn_clause: {
      key: "mfn_clause",
      label: "Most favored nations",
      group: "side_letter",
      mathRelevant: false,
      lpScoped: true,
      norm: "MFN lets an LP elect side-letter terms granted to comparable LPs.",
      bookRef: "Venture Deals Ch. 10, side letters",
      explainSeed: "This LP can claim what other LPs negotiated.",
      missingSeverity: "info",
      normalize: (raw) => {
        const o = obj(raw);
        const present = coerceBool(o.present);
        if (present === null) return null;
        return { present, scope: coerceText(o.scope) };
      },
      assess: (n) =>
        n.present
          ? info(
              "MFN present; any fee break elsewhere may propagate. Review elections by hand each close.",
            )
          : ok("No MFN."),
    },
    side_letter_fee_break: {
      key: "side_letter_fee_break",
      label: "Fee break",
      group: "side_letter",
      mathRelevant: true,
      lpScoped: true,
      norm: "Anchor LPs sometimes negotiate a reduced fee or carry.",
      bookRef: "Venture Deals Ch. 10, side letters",
      explainSeed: "A reduced fee or carry for this LP only.",
      missingSeverity: "info",
      normalize: (raw) => {
        const o = obj(raw);
        const mgmtZero = o.mgmtPctOverride === 0 || o.mgmtPctOverride === "0" ? 0 : null;
        const mgmtPctOverride = pctOrNull(o.mgmtPctOverride, 10) ?? mgmtZero;
        const carryPctOverride = pctOrNull(o.carryPctOverride, 50);
        if (mgmtPctOverride === null && carryPctOverride === null) return null;
        return { mgmtPctOverride, carryPctOverride };
      },
      assess: (n) => {
        const parts: string[] = [];
        if (n.mgmtPctOverride !== null) parts.push(`fee ${n.mgmtPctOverride}%`);
        if (n.carryPctOverride !== null) parts.push(`carry ${n.carryPctOverride}%`);
        return info(
          `Override for this LP: ${parts.join(", ")}. The math honors it once confirmed.`,
        );
      },
    },
    excuse_rights: {
      key: "excuse_rights",
      label: "Excuse rights",
      group: "side_letter",
      mathRelevant: false,
      lpScoped: true,
      norm: "Policy-bound LPs may be excused from specific investments.",
      bookRef: "Venture Deals Ch. 10, side letters",
      explainSeed: "This LP can sit out certain investments (policy or regulatory).",
      missingSeverity: "info",
      normalize: (raw) => {
        const present = coerceBool(obj(raw).present);
        if (present === null) return null;
        return { present };
      },
      assess: (n) =>
        n.present
          ? info(
              "Excuse rights exist; excused capital changes per-deal allocations (not modeled in v1).",
            )
          : ok("No excuse rights."),
    },
    co_investment_rights: {
      key: "co_investment_rights",
      label: "Co-investment rights",
      group: "side_letter",
      mathRelevant: false,
      lpScoped: true,
      norm: "Larger LPs often get co-investment access, usually fee-free.",
      bookRef: "Venture Deals Ch. 10, side letters",
      explainSeed: "This LP gets offered direct co-investment alongside the fund.",
      missingSeverity: "info",
      normalize: (raw) => {
        const present = coerceBool(obj(raw).present);
        if (present === null) return null;
        return { present };
      },
      assess: (n) =>
        n.present ? info("Co-investment rights granted.") : ok("No co-investment rights."),
    },
  };
}

export const TERM_DEFS = defs();

export const MATH_RELEVANT_KEYS = TERM_KEYS.filter((k) => TERM_DEFS[k].mathRelevant);
export const LP_SCOPED_KEYS = TERM_KEYS.filter((k) => TERM_DEFS[k].lpScoped);

/** Term groups routed to separate extraction windows by the sectioner. */
export const EXTRACTION_GROUPS: { group: TermGroup; keys: TermKey[] }[] = (
  ["economics", "carry", "capital", "governance", "reporting", "side_letter"] as TermGroup[]
).map((group) => ({ group, keys: TERM_KEYS.filter((k) => TERM_DEFS[k].group === group) }));
