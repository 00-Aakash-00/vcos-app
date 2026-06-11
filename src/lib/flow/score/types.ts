// Domain types for Flow's thesis-match scoring. The contract mirrors the house
// doctrine (terms/types.ts): the model produces grounded assessments; CODE
// computes every number, note, and band. A score measures fit with the scope's
// OWN stated thesis — never an invest/pass verdict, never company quality.

import type { BusinessModel, Geography, Sector, Stage } from "@/lib/thesis/types";

export const RUBRIC_VERSION = "thesis-fit.2026-06";

export type FitDimensionKey =
  | "stage"
  | "sector"
  | "narrative"
  | "check_size"
  | "geography"
  | "traction"
  | "business_model"
  | "founders";

export const FIT_DIMENSION_KEYS: FitDimensionKey[] = [
  "stage",
  "sector",
  "narrative",
  "check_size",
  "geography",
  "traction",
  "business_model",
  "founders",
];

// unknown is first-class abstention: it is EXCLUDED from the aggregate entirely
// (numerator and denominator). Missing data never reads as a mismatch.
export type FitVerdict = "fit" | "partial" | "mismatch" | "unknown";

// Why a dimension abstained: the pitch never states it, or the thesis never
// constrains it. Drives the deterministic note, never the math.
export type UnknownReason = "deal_missing" | "thesis_empty";

export type FitBand = "strong" | "good" | "partial" | "outside" | "conflict";

export type DealScoreStatus = "queued" | "running" | "scored" | "insufficient" | "stale" | "failed";

export interface DimensionAssessment {
  key: FitDimensionKey;
  verdict: FitVerdict;
  /** Present only when verdict === "unknown". */
  reason?: UnknownReason;
  /** One plain-English line. Code-built for structured dims, never the model. */
  note: string;
  /** Verbatim quote from a profile cell (value or evidence), verified in code. */
  dealEvidence: { quote: string; field: string } | null;
  /** Code-built from thesis fields ("Backs pre-seed and seed") or a verified raw-thesis quote. */
  thesisBasis: string | null;
  /** Raised only by the adversarial critic; renders as "second look suggested". */
  needsReview: boolean;
}

// A VERIFIED conflict (both quotes ground verbatim) caps the score; a claimed
// conflict that failed verification degrades to `possible` — surfaced for a
// manual check, never capping on an unverified model claim.
export interface AntiThesisConflict {
  thesisQuote: string;
  dealQuote: string;
  field: string;
  note: string;
}

export interface AntiThesisResult {
  conflicts: AntiThesisConflict[];
  possible: { note: string }[];
}

export const emptyAntiThesis = (): AntiThesisResult => ({ conflicts: [], possible: [] });

// The deal's facets mapped onto the thesis vocabulary (code lookups first, the
// voted LLM fallback for the rest), each carrying its grounding quote.
export interface DealFacets {
  stage: Stage | null;
  sectors: Sector[];
  geographies: Geography[];
  businessModels: BusinessModel[];
  askUsd: number | null;
  /** Per-facet grounding: which profile field + verbatim quote backed the mapping. */
  evidence: Partial<
    Record<
      "stage" | "sector" | "geography" | "business_model" | "check_size",
      { quote: string; field: string }
    >
  >;
}

export interface ScoreOutcome {
  status: "scored" | "insufficient";
  score: number | null;
  band: FitBand | null;
  coveragePct: number;
  /** Code-built band copy (fit language only), never model output. */
  summaryLine: string;
}

// The deal_scores row as the UI consumes it (sanitized at the read layer).
export interface DealFit {
  status: DealScoreStatus;
  score: number | null;
  band: FitBand | null;
  coveragePct: number;
  summaryLine: string | null;
  dimensions: DimensionAssessment[];
  antiThesis: AntiThesisResult;
  rationale: string | null;
  passNote: string | null;
  scoredAt: string | null;
  rubricVersion: string | null;
}
