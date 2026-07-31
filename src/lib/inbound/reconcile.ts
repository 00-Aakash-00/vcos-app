import { type Cell, type CompanyProfileCells, type Person, PROFILE_FIELD_KEYS } from "./types";
import { uncertainFields } from "./verify";

// Deterministic merge of the verified Cells into the company_profiles row shape:
// scalar columns for list/query + the full Cell-wrapped `fields` jsonb (thesis
// convention) + `extraction` provenance. Derives domain and overall confidence
// in code (Karpathy: code for anything exact).

function val<T>(c: Cell<T>): T | null {
  return c.status === "missing" ? null : c.value;
}

function domainFromWebsite(website: string | null): string | null {
  if (!website) return null;
  try {
    const u = new URL(website.startsWith("http") ? website : `https://${website}`);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export interface ReconciledProfile {
  company_name: string | null;
  website: string | null;
  domain: string | null;
  elevator_pitch: string | null;
  industry: string | null; // comma-joined for the column; full array stays in `fields`
  business_model: string | null;
  stage: string | null;
  location: string | null;
  people: Person[];
  fields: CompanyProfileCells;
  extraction: {
    model: string;
    uncertainFields: string[];
    confidenceByField: Record<string, number>;
    // Mean confidence over the fields that were found. It is a validity signal for
    // those cells, never a correctness signal for the profile, and it ignores every
    // field the extractor abstained on: only meaningful when read with groundedFields.
    overallConfidence: number;
    // Coverage of this run: fields with a value, out of PROFILE_FIELD_KEYS.
    groundedFields: number;
    totalFields: number;
    extractedAt: string;
  };
}

export function reconcileProfile(
  cells: CompanyProfileCells,
  model: string,
  extractedAt: string,
): ReconciledProfile {
  const website = val(cells.website);
  const industryArr = val(cells.industry) ?? [];
  const people = val(cells.team) ?? [];

  const confidenceByField: Record<string, number> = {};
  let sum = 0;
  let present = 0;
  for (const key of PROFILE_FIELD_KEYS) {
    const c = cells[key] as Cell<unknown>;
    confidenceByField[key] = c.confidence;
    if (c.status !== "missing") {
      sum += c.confidence;
      present += 1;
    }
  }

  return {
    company_name: val(cells.company_name),
    website,
    domain: domainFromWebsite(website),
    elevator_pitch: val(cells.elevator_pitch),
    industry: industryArr.length ? industryArr.join(", ") : null,
    business_model: val(cells.business_model),
    stage: val(cells.stage),
    location: val(cells.location),
    people,
    fields: cells,
    extraction: {
      model,
      uncertainFields: uncertainFields(cells),
      confidenceByField,
      overallConfidence: present ? Math.round((sum / present) * 100) / 100 : 0,
      groundedFields: present,
      totalFields: PROFILE_FIELD_KEYS.length,
      extractedAt,
    },
  };
}
