// Domain types for the investment-thesis layer.
//
// `ThesisFields` is the single source of truth for the structured thesis. The
// same shape (snake_case keys) is produced by the Groq extraction, rendered by
// the survey form, summarized on the review screen, and edited in Settings.
// Every field is optional: funds range from mega-funds to solo angels and SPVs,
// so the only required input is the free-text thesis itself.

export type ThesisScope = "personal" | "fund";
export type ThesisStatus = "draft" | "completed" | "skipped";

export type FundType = "fund" | "micro_vc" | "solo_gp" | "spv_syndicate" | "angel" | "accelerator";

export type Stage =
  | "pre_seed"
  | "seed"
  | "series_a"
  | "series_b"
  | "series_c_plus"
  | "growth"
  | "all_stages";

export type Sector =
  | "ai_ml"
  | "fintech"
  | "healthcare"
  | "biotech"
  | "deeptech"
  | "b2b_saas"
  | "vertical_saas"
  | "consumer"
  | "marketplace"
  | "hardware"
  | "climate"
  | "cybersecurity"
  | "crypto_web3"
  | "generalist"
  | "other";

export type Geography =
  | "us"
  | "canada"
  | "latam"
  | "europe"
  | "uk"
  | "mena"
  | "africa"
  | "india"
  | "sea"
  | "china"
  | "apac"
  | "global";

export type BusinessModel =
  | "saas"
  | "marketplace"
  | "hardware"
  | "b2b"
  | "b2c"
  | "b2b2c"
  | "transactional";

export type LeadPreference = "lead" | "follow" | "either";

export type ThesisType = "thesis_driven" | "thematic" | "opportunistic";

export interface ThesisFields {
  fund_type: FundType | null;
  stages: Stage[];
  sectors: Sector[];
  geographies: Geography[];
  check_size_min_usd: number | null;
  check_size_max_usd: number | null;
  business_models: BusinessModel[];
  lead_preference: LeadPreference | null;
  thesis_type: ThesisType | null;
  ownership_target_min_pct: number | null;
  ownership_target_max_pct: number | null;
  fund_size_usd: number | null;
  vintage_year: number | null;
  anti_thesis: string | null;
  founder_preferences: string | null;
  traction_requirements: string | null;
  thesis_summary: string | null;
  additional_notes: string | null;
}

// What the LLM step returns to the UI (never written to the DB until the user
// reviews and saves). `uncertainFields` are keys the model inferred rather than
// found stated outright, so the UI can flag them for a human double-check.
export interface ThesisExtraction {
  fields: ThesisFields;
  uncertainFields: string[];
}

// The persisted thesis as the app consumes it.
export interface ThesisRecord {
  rawThesis: string;
  fields: ThesisFields;
  status: ThesisStatus;
  uncertainFields: string[];
  updatedAt: string | null;
}
