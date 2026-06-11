// The versioned fit rubric: the ONLY source of scores, verdicts, and band copy
// in Flow scoring (the norms.ts doctrine: severity is never an LLM output).
// Comparators take the deal's verified facets and the thesis's structured
// fields; the aggregate renormalizes over known dimensions so abstention never
// penalizes a deal. A verified anti-thesis conflict caps the score — a fit
// statement about the fund's OWN stated exclusions, not a quality judgment.

import { formatUsdCompact, formatUsdRange, labelOf } from "@/lib/thesis/format";
import type { BusinessModel, Geography, Sector, Stage, ThesisFields } from "@/lib/thesis/types";
import type {
  AntiThesisResult,
  DimensionAssessment,
  FitBand,
  FitDimensionKey,
  FitVerdict,
  ScoreOutcome,
  UnknownReason,
} from "./types";

// SME weighting: stage and sector are the two hard filters a partner applies
// first; narrative is the conviction dimension for thesis-driven funds;
// founders is low-weight by design (it usually abstains). Sums to 100.
export const WEIGHTS: Record<FitDimensionKey, number> = {
  stage: 20,
  sector: 20,
  narrative: 15,
  check_size: 12,
  geography: 10,
  traction: 10,
  business_model: 8,
  founders: 5,
};

export const VERDICT_POINTS: Record<Exclude<FitVerdict, "unknown">, number> = {
  fit: 1,
  partial: 0.5,
  mismatch: 0,
};

// A verified anti-thesis conflict caps the number here so a conflicting deal
// cannot rank top-of-inbox. The banner (both quotes) is the real surface; the
// partner decides.
export const ANTI_THESIS_CAP = 20;

// Below this much known rubric weight (or fewer than 2 known dimensions) the
// honest answer is "not enough to score", not a fake number.
export const MIN_COVERAGE_PCT = 40;
export const MIN_KNOWN_DIMENSIONS = 2;

// ---- Deterministic comparator tables ----------------------------------------

// One rung apart on the stage ladder = partial (a seed fund seeing a Series A
// deal is adjacent, not wrong).
const STAGE_LADDER: Stage[] = [
  "pre_seed",
  "seed",
  "series_a",
  "series_b",
  "series_c_plus",
  "growth",
];

// Conservative sector affinity (symmetric): near enough that a partner would
// still read the deck. Deliberately small; everything else is a mismatch.
const SECTOR_AFFINITY: [Sector, Sector][] = [
  ["ai_ml", "deeptech"],
  ["ai_ml", "b2b_saas"],
  ["b2b_saas", "vertical_saas"],
  ["healthcare", "biotech"],
  ["consumer", "marketplace"],
  ["hardware", "deeptech"],
  ["climate", "deeptech"],
  ["cybersecurity", "b2b_saas"],
];

// Region containment: a thesis region covers these deal regions outright.
const GEO_CONTAINMENT: Partial<Record<Geography, Geography[]>> = {
  apac: ["sea", "india", "china"],
  europe: ["uk"],
};

// Sibling regions a partner would treat as close-enough = partial.
const GEO_SIBLINGS: [Geography, Geography][] = [["us", "canada"]];

// Business-model umbrellas, ONE-directional: the broad THESIS side (left)
// covers the specific deal side (right) at PARTIAL strength (a "B2B" thesis
// probably welcomes a SaaS deal, but consumer SaaS exists). The reverse never
// holds: a SaaS-specialist thesis should not partially match a vague "B2B"
// deal, which could be services.
const MODEL_UMBRELLAS: [BusinessModel, BusinessModel][] = [
  ["b2b", "saas"],
  ["b2b", "b2b2c"],
  ["b2c", "b2b2c"],
];

// ---- Assessment helpers ------------------------------------------------------

const unknown = (
  key: FitDimensionKey,
  reason: UnknownReason,
  note: string,
): DimensionAssessment => ({
  key,
  verdict: "unknown",
  reason,
  note,
  dealEvidence: null,
  thesisBasis: null,
  needsReview: false,
});

interface Verdict {
  verdict: Exclude<FitVerdict, "unknown">;
  note: string;
}

const labels = (field: keyof ThesisFields, values: string[]): string =>
  values.map((v) => labelOf(field, v)).join(", ");

// ---- Structured comparators (pure; deal side already canonical) --------------

export function compareStage(thesisStages: Stage[], dealStage: Stage): Verdict {
  const basis = labels("stages", thesisStages);
  const dealLabel = labelOf("stages", dealStage);
  if (thesisStages.includes("all_stages")) {
    return { verdict: "fit", note: "Your thesis is stage-agnostic." };
  }
  if (thesisStages.includes(dealStage)) {
    return { verdict: "fit", note: `${dealLabel} is inside your stated range (${basis}).` };
  }
  const di = STAGE_LADDER.indexOf(dealStage);
  if (di !== -1) {
    const adjacent = thesisStages.some((s) => {
      const ti = STAGE_LADDER.indexOf(s);
      return ti !== -1 && Math.abs(ti - di) === 1;
    });
    if (adjacent) {
      return {
        verdict: "partial",
        note: `${dealLabel} is one stage outside your stated range (${basis}).`,
      };
    }
  }
  return { verdict: "mismatch", note: `${dealLabel} is outside your stated range (${basis}).` };
}

export function compareSector(thesisSectors: Sector[], dealSectors: Sector[]): Verdict {
  const basis = labels("sectors", thesisSectors);
  const dealLabel = labels("sectors", dealSectors);
  if (thesisSectors.includes("generalist")) {
    return { verdict: "fit", note: "Your thesis has a generalist mandate." };
  }
  if (dealSectors.some((d) => thesisSectors.includes(d))) {
    return { verdict: "fit", note: `${dealLabel} overlaps your stated sectors (${basis}).` };
  }
  const near = dealSectors.some((d) =>
    thesisSectors.some((t) =>
      SECTOR_AFFINITY.some(([a, b]) => (a === d && b === t) || (a === t && b === d)),
    ),
  );
  if (near) {
    return {
      verdict: "partial",
      note: `${dealLabel} is adjacent to your stated sectors (${basis}).`,
    };
  }
  return { verdict: "mismatch", note: `${dealLabel} is outside your stated sectors (${basis}).` };
}

export function compareGeo(thesisGeos: Geography[], dealGeos: Geography[]): Verdict {
  const basis = labels("geographies", thesisGeos);
  const dealLabel = labels("geographies", dealGeos);
  if (thesisGeos.includes("global")) {
    return { verdict: "fit", note: "Your thesis invests globally." };
  }
  // A "remote/worldwide" deal can be backed from anywhere, but the region is
  // unconfirmed: partial, not fit.
  if (dealGeos.includes("global")) {
    return {
      verdict: "partial",
      note: "The company reads as remote or distributed, so the region is unconfirmed.",
    };
  }
  const covered = (t: Geography, d: Geography) => t === d || (GEO_CONTAINMENT[t] ?? []).includes(d);
  if (dealGeos.some((d) => thesisGeos.some((t) => covered(t, d)))) {
    return { verdict: "fit", note: `${dealLabel} is inside your stated geographies (${basis}).` };
  }
  const sibling = dealGeos.some((d) =>
    thesisGeos.some((t) =>
      GEO_SIBLINGS.some(([a, b]) => (a === d && b === t) || (a === t && b === d)),
    ),
  );
  if (sibling) {
    return {
      verdict: "partial",
      note: `${dealLabel} neighbors your stated geographies (${basis}).`,
    };
  }
  return {
    verdict: "mismatch",
    note: `${dealLabel} is outside your stated geographies (${basis}).`,
  };
}

export function compareModel(thesisModels: BusinessModel[], dealModels: BusinessModel[]): Verdict {
  const basis = labels("business_models", thesisModels);
  const dealLabel = labels("business_models", dealModels);
  if (dealModels.some((d) => thesisModels.includes(d))) {
    return { verdict: "fit", note: `${dealLabel} matches your stated models (${basis}).` };
  }
  const umbrella = dealModels.some((d) =>
    thesisModels.some((t) =>
      MODEL_UMBRELLAS.some(([broad, specific]) => broad === t && specific === d),
    ),
  );
  if (umbrella) {
    return {
      verdict: "partial",
      note: `${dealLabel} sits under your stated models (${basis}).`,
    };
  }
  return { verdict: "mismatch", note: `${dealLabel} is outside your stated models (${basis}).` };
}

// Soft bands on purpose: a fund writes a FRACTION of a round, so the ask only
// mismatches at extremes. fit: ask within [min/2, max*4]; partial: within
// [min/4, max*8]; beyond that, mismatch. One-sided ranges check only their side.
export function compareCheckSize(
  minUsd: number | null,
  maxUsd: number | null,
  askUsd: number,
): Verdict {
  const range = formatUsdRange(minUsd, maxUsd) ?? "";
  const ask = formatUsdCompact(askUsd);
  const aboveFloor = (f: number) => (minUsd == null ? true : askUsd >= minUsd / f);
  const belowCeil = (f: number) => (maxUsd == null ? true : askUsd <= maxUsd * f);
  if (aboveFloor(2) && belowCeil(4)) {
    return { verdict: "fit", note: `A ${ask} raise sits well with your ${range} check.` };
  }
  if (aboveFloor(4) && belowCeil(8)) {
    return {
      verdict: "partial",
      note: `A ${ask} raise stretches your ${range} check, but is workable.`,
    };
  }
  const tooSmall = minUsd != null && askUsd < minUsd / 4;
  return {
    verdict: "mismatch",
    note: tooSmall
      ? `A ${ask} raise is too small to deploy your ${range} check.`
      : `A ${ask} raise is far beyond your ${range} check.`,
  };
}

// ---- Aggregation (the only place a score number is born) ---------------------

const BAND_LINES: Record<FitBand | "insufficient", string> = {
  strong: "Strong fit with your thesis",
  good: "Good fit with your thesis",
  partial: "Partial fit with your thesis",
  outside: "Outside your stated thesis",
  conflict: "Conflicts with your anti-thesis",
  insufficient: "Not enough information to score",
};

export function bandOf(score: number): Exclude<FitBand, "conflict"> {
  if (score >= 80) return "strong";
  if (score >= 60) return "good";
  if (score >= 40) return "partial";
  return "outside";
}

export function summaryLineOf(band: FitBand | "insufficient"): string {
  return BAND_LINES[band];
}

export function aggregateScore(
  assessments: DimensionAssessment[],
  antiThesis: AntiThesisResult,
): ScoreOutcome {
  const known = assessments.filter((a) => a.verdict !== "unknown");
  const knownWeight = known.reduce((sum, a) => sum + WEIGHTS[a.key], 0);
  // Weights sum to 100, so the known weight IS the coverage percentage.
  const coveragePct = knownWeight;

  if (knownWeight < MIN_COVERAGE_PCT || known.length < MIN_KNOWN_DIMENSIONS) {
    return {
      status: "insufficient",
      score: null,
      band: null,
      coveragePct,
      summaryLine: summaryLineOf("insufficient"),
    };
  }

  const raw = known.reduce(
    (sum, a) => sum + WEIGHTS[a.key] * VERDICT_POINTS[a.verdict as Exclude<FitVerdict, "unknown">],
    0,
  );
  let score = Math.round((100 * raw) / knownWeight);

  let band: FitBand;
  if (antiThesis.conflicts.length > 0) {
    score = Math.min(score, ANTI_THESIS_CAP);
    band = "conflict";
  } else {
    band = bandOf(score);
  }

  return { status: "scored", score, band, coveragePct, summaryLine: summaryLineOf(band) };
}

// ---- Deterministic unknown notes ---------------------------------------------

export const DEAL_MISSING_NOTES: Record<FitDimensionKey, string> = {
  stage: "No stage stated in the deck or email.",
  sector: "No sector readable from the pitch.",
  narrative: "The pitch is too thin to read against your thesis narrative.",
  check_size: "No raise amount stated in the pitch.",
  geography: "No location stated in the pitch.",
  traction: "No traction details stated in the pitch.",
  business_model: "No business model readable from the pitch.",
  founders: "No team details stated in the pitch.",
};

export const THESIS_EMPTY_NOTES: Record<FitDimensionKey, string> = {
  stage: "Your thesis does not state stages.",
  sector: "Your thesis does not state sectors.",
  narrative: "Your thesis has no written summary to read against.",
  check_size: "Your thesis does not state a check size.",
  geography: "Your thesis does not state geographies.",
  traction: "Your thesis does not state traction requirements.",
  business_model: "Your thesis does not state business models.",
  founders: "Your thesis does not state founder preferences.",
};

export function unknownAssessment(
  key: FitDimensionKey,
  reason: UnknownReason,
): DimensionAssessment {
  return unknown(
    key,
    reason,
    reason === "deal_missing" ? DEAL_MISSING_NOTES[key] : THESIS_EMPTY_NOTES[key],
  );
}

// ---- Friendly labels for the fit panel / table tooltips -----------------------

export const DIMENSION_LABELS: Record<FitDimensionKey, string> = {
  stage: "Stage",
  sector: "Sector",
  narrative: "Narrative",
  check_size: "Check size",
  geography: "Geography",
  traction: "Traction",
  business_model: "Business model",
  founders: "Founders",
};
