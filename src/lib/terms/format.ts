// Presentation helpers for the Terms surfaces. Pure and tiny (the
// inbound-format convention) so server pages and client components share them.
// Every string here is CODE-rendered from verified data; no model text.

import { clauseDef, SEVERITY_LABELS, WALK_AWAY_LABEL } from "./norms";
import type { ClauseKey, NormalizedClauses, Severity, TermSheetSummary } from "./types";

export const DASH = "-";

// Compact USD: $4.0M, $750k, $20M. Mono + tabular-nums at the call site.
export function formatUsdCompact(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return DASH;
  if (n >= 1e9) return `$${trimZero((n / 1e9).toFixed(1))}B`;
  if (n >= 1e6) return `$${trimZero((n / 1e6).toFixed(1))}M`;
  if (n >= 1e3) return `$${Math.round(n / 1e3)}k`;
  return `$${Math.round(n)}`;
}

function trimZero(s: string): string {
  return s.endsWith(".0") ? s.slice(0, -2) : s;
}

const PARTICIPATION_LABELS: Record<string, string> = {
  non_participating: "Non-participating",
  participating_capped: "Participating, capped",
  participating_uncapped: "Participating, no cap",
};

const ANTI_DILUTION_LABELS: Record<string, string> = {
  weighted_average_broad: "Broad-based weighted average",
  weighted_average_narrow: "Narrow-based weighted average",
  full_ratchet: "Full ratchet",
  none: "None",
};

const SENIORITY_LABELS: Record<string, string> = {
  pari_passu: "Pari passu",
  senior_stack: "Stacked, last money first",
  junior: "Junior to existing preferred",
};

// Render a verified normalized clause value as one short, plain line.
export function formatClauseValue(key: ClauseKey, normalized: unknown): string {
  if (normalized == null) return DASH;
  const n = normalized as Record<string, unknown>;
  switch (key) {
    case "valuation_pre_money":
    case "valuation_post_money":
      return formatUsdCompact(Number(n.usd));
    case "liquidation_preference_multiple":
      return `${n.multiple}x`;
    case "liquidation_preference_seniority":
      return SENIORITY_LABELS[String(n.kind)] ?? String(n.kind);
    case "participation":
      return PARTICIPATION_LABELS[String(n.kind)] ?? String(n.kind);
    case "participation_cap":
      return n.multiple == null ? "No cap stated" : `${n.multiple}x cap`;
    case "dividends": {
      const pct = n.pct == null ? "Unstated rate" : `${n.pct}%`;
      return `${pct}, ${n.cumulative ? "cumulative" : "non-cumulative"}`;
    }
    case "anti_dilution_type":
      return ANTI_DILUTION_LABELS[String(n.kind)] ?? String(n.kind);
    case "anti_dilution_carveouts": {
      const parts = [
        n.employeePool ? "employee pool" : null,
        n.mna ? "M&A" : null,
        n.equipment ? "equipment" : null,
      ].filter(Boolean);
      return parts.length ? `Carve-outs: ${parts.join(", ")}` : "No standard carve-outs";
    }
    case "option_pool":
      return `${n.pct}% of fully diluted`;
    case "option_pool_timing":
      return n.timing === "pre_money" ? "Inside the pre-money" : "Created post-money";
    case "vesting": {
      const credit = Number(n.founderCreditMonths) > 0 ? `, ${n.founderCreditMonths}mo credit` : "";
      return `${n.years}yr, ${n.cliffMonths}mo cliff${credit}`;
    }
    case "acceleration": {
      if (n.kind === "none") return "None";
      const months = n.extraMonths != null ? `, ${n.extraMonths}mo` : "";
      return `${n.kind === "double_trigger" ? "Double trigger" : "Single trigger"}${months}`;
    }
    case "board_composition":
      return `${n.founders} founder / ${n.investors} investor / ${n.independents} independent`;
    case "protective_provisions": {
      const items = Array.isArray(n.items) ? n.items.length : 0;
      return `${items || "Customary"} item${items === 1 ? "" : "s"}, ${
        n.voting === "per_series" ? "per-series vote" : "single-class vote"
      }`;
    }
    case "drag_along":
    case "co_sale":
    case "information_rights":
    case "pay_to_play":
      return n.present ? "Present" : "Expressly absent";
    case "rofr_pro_rata": {
      if (!n.present) return "Expressly absent";
      return n.multipleOfProRata != null && Number(n.multipleOfProRata) > 1
        ? `${n.multipleOfProRata}x super pro-rata`
        : "Standard pro-rata";
    }
    case "registration_rights": {
      const parts = [
        n.demand ? "demand" : null,
        n.piggyback ? "piggyback" : null,
        n.s3 ? "S-3" : null,
      ]
        .filter(Boolean)
        .join(" + ");
      return parts ? `Customary (${parts})` : "Customary";
    }
    case "redemption_rights": {
      if (!n.present) return "None";
      const from = n.startYear != null ? `from year ${n.startYear}` : "start unstated";
      return n.adverseChangeTrigger
        ? `Present, adverse-change trigger, ${from}`
        : `Present, ${from}`;
    }
    case "no_shop":
      return n.days == null ? "Window unstated" : `${n.days} days`;
    case "conditions_precedent": {
      const count = Array.isArray(n.items) ? n.items.length : 0;
      const ic = n.icApprovalAfterSignature ? ", IC approval after signature" : "";
      return `${count || "Customary"} condition${count === 1 ? "" : "s"}${ic}`;
    }
    case "legal_fees":
      return n.capUsd == null ? "No cap" : `${formatUsdCompact(Number(n.capUsd))} cap`;
    default:
      return DASH;
  }
}

// Severity pill metadata. Ink-only discipline: the strongest state is solid
// black ink, never a color fill (the report frame's single orange lives in the
// verdict headline, not here).
export function severityMeta(
  severity: Severity,
  walkAway: boolean,
): { label: string; className: string } {
  const label = walkAway && severity === "red_flag" ? WALK_AWAY_LABEL : SEVERITY_LABELS[severity];
  switch (severity) {
    case "red_flag":
      return { label, className: "border-transparent bg-black text-white" };
    case "caution":
      return { label, className: "border-black/45 text-black" };
    case "info":
      return { label, className: "border-black/20 text-black/55" };
    default:
      return { label, className: "border-black/15 text-black/40" };
  }
}

// The verdict frame copy: composed in code from the deterministic summary.
export function verdictCopy(summary: TermSheetSummary | null): {
  headline: string;
  sub: string;
} {
  if (!summary?.verdict) {
    return { headline: "Reading the sheet.", sub: "The analysis has not finished yet." };
  }
  const { flags } = summary;
  if (summary.verdict === "walk") {
    return {
      headline: "Consider walking.",
      sub: `${flags.red_flag} clause${flags.red_flag === 1 ? " is" : "s are"} far enough off market that the book's guidance is to question the deal itself.`,
    };
  }
  if (summary.verdict === "negotiate") {
    const parts = [
      flags.red_flag > 0 ? `${flags.red_flag} red flag${flags.red_flag === 1 ? "" : "s"}` : null,
      flags.caution > 0 ? `${flags.caution} to negotiate` : null,
    ].filter(Boolean);
    return {
      headline: "Negotiate before signing.",
      sub: `${parts.join(" and ")} against the Venture Deals norms. The full briefing is below, clause by clause.`,
    };
  }
  return {
    headline: "Clean sheet.",
    sub: "Every benchmarked clause sits at or near market standard. Read the briefing, then sign with your eyes open.",
  };
}

// Numeric clauses that get a market meter (norm tick vs this sheet's position).
export function meterFor(
  key: ClauseKey,
  normalized: unknown,
): { min: number; max: number; norm: number; value: number; format: (n: number) => string } | null {
  if (normalized == null) return null;
  const n = normalized as Record<string, unknown>;
  switch (key) {
    case "liquidation_preference_multiple":
      return {
        min: 0,
        max: 4,
        norm: 1,
        value: Number(n.multiple),
        format: (x) => `${x}x`,
      };
    case "option_pool":
      return {
        min: 0,
        max: 30,
        norm: 15,
        value: Number(n.pct),
        format: (x) => `${x}%`,
      };
    case "no_shop":
      return n.days == null
        ? null
        : { min: 0, max: 120, norm: 45, value: Number(n.days), format: (x) => `${x}d` };
    default:
      return null;
  }
}

export function clauseLabel(key: ClauseKey): string {
  return clauseDef(key).label;
}

export function clauseNorm(key: ClauseKey): string {
  return clauseDef(key).norm;
}

export type { NormalizedClauses };
