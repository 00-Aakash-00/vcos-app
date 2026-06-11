// The full fit computation, DB-free (the eval harness runs this directly):
// facet mapping -> structured comparators -> semantic assessment -> anti-thesis
// screen -> deterministic aggregate. run.ts wraps this in the claim/persist
// machinery; nothing here writes anywhere.

import type { CompanyProfileCells } from "@/lib/inbound/types";
import { formatUsdRange, labelOf } from "@/lib/thesis/format";
import type { ThesisFields } from "@/lib/thesis/types";
import { assessSemanticDims, screenAntiThesis } from "./assess";
import { mapDealFacets } from "./facets";
import {
  aggregateScore,
  compareCheckSize,
  compareGeo,
  compareModel,
  compareSector,
  compareStage,
  unknownAssessment,
} from "./rubric";
import type {
  AntiThesisResult,
  DealFacets,
  DimensionAssessment,
  FitDimensionKey,
  ScoreOutcome,
} from "./types";

export interface FitComputation {
  facets: DealFacets;
  dimensions: DimensionAssessment[];
  antiThesis: AntiThesisResult;
  outcome: ScoreOutcome;
}

const list = (field: keyof ThesisFields, values: string[]): string =>
  values.map((v) => labelOf(field, v)).join(", ");

// Code-built thesis-side lines for the structured dimensions ("Backs Pre-seed,
// Seed") — the model never writes these.
function structuredDims(facets: DealFacets, fields: ThesisFields): DimensionAssessment[] {
  const out: DimensionAssessment[] = [];

  // stage
  if (!fields.stages.length) out.push(unknownAssessment("stage", "thesis_empty"));
  else if (!facets.stage) out.push(unknownAssessment("stage", "deal_missing"));
  else {
    const v = compareStage(fields.stages, facets.stage);
    out.push({
      key: "stage",
      verdict: v.verdict,
      note: v.note,
      dealEvidence: facets.evidence.stage ?? null,
      thesisBasis: `Backs ${list("stages", fields.stages)}`,
      needsReview: false,
    });
  }

  // sector
  if (!fields.sectors.length) out.push(unknownAssessment("sector", "thesis_empty"));
  else if (!facets.sectors.length) out.push(unknownAssessment("sector", "deal_missing"));
  else {
    const v = compareSector(fields.sectors, facets.sectors);
    out.push({
      key: "sector",
      verdict: v.verdict,
      note: v.note,
      dealEvidence: facets.evidence.sector ?? null,
      thesisBasis: `Focused on ${list("sectors", fields.sectors)}`,
      needsReview: false,
    });
  }

  // check size
  const min = fields.check_size_min_usd;
  const max = fields.check_size_max_usd;
  if (min == null && max == null) out.push(unknownAssessment("check_size", "thesis_empty"));
  else if (facets.askUsd == null) out.push(unknownAssessment("check_size", "deal_missing"));
  else {
    const v = compareCheckSize(min, max, facets.askUsd);
    out.push({
      key: "check_size",
      verdict: v.verdict,
      note: v.note,
      dealEvidence: facets.evidence.check_size ?? null,
      thesisBasis: `Writes ${formatUsdRange(min, max)} checks`,
      needsReview: false,
    });
  }

  // geography
  if (!fields.geographies.length) out.push(unknownAssessment("geography", "thesis_empty"));
  else if (!facets.geographies.length) out.push(unknownAssessment("geography", "deal_missing"));
  else {
    const v = compareGeo(fields.geographies, facets.geographies);
    out.push({
      key: "geography",
      verdict: v.verdict,
      note: v.note,
      dealEvidence: facets.evidence.geography ?? null,
      thesisBasis: `Invests in ${list("geographies", fields.geographies)}`,
      needsReview: false,
    });
  }

  // business model
  if (!fields.business_models.length) out.push(unknownAssessment("business_model", "thesis_empty"));
  else if (!facets.businessModels.length)
    out.push(unknownAssessment("business_model", "deal_missing"));
  else {
    const v = compareModel(fields.business_models, facets.businessModels);
    out.push({
      key: "business_model",
      verdict: v.verdict,
      note: v.note,
      dealEvidence: facets.evidence.business_model ?? null,
      thesisBasis: `Backs ${list("business_models", fields.business_models)} models`,
      needsReview: false,
    });
  }

  return out;
}

const DIM_ORDER: FitDimensionKey[] = [
  "stage",
  "sector",
  "narrative",
  "check_size",
  "geography",
  "traction",
  "business_model",
  "founders",
];

export async function computeDealFit(
  cells: CompanyProfileCells,
  fields: ThesisFields,
  rawThesis: string,
): Promise<FitComputation> {
  const facets = await mapDealFacets(cells);

  // Semantic assessment and the anti-thesis screen are independent model
  // surfaces; run them concurrently.
  const [semantic, antiThesis] = await Promise.all([
    assessSemanticDims(cells, fields, rawThesis),
    screenAntiThesis(cells, fields),
  ]);

  const dims = [...structuredDims(facets, fields), ...semantic].sort(
    (a, b) => DIM_ORDER.indexOf(a.key) - DIM_ORDER.indexOf(b.key),
  );

  return { facets, dimensions: dims, antiThesis, outcome: aggregateScore(dims, antiThesis) };
}
