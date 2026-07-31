// The Field Contract — the core anti-hallucination lever (Karpathy: keep the
// model on a leash; verify, don't trust; mark missing, never guess). Every
// extracted fact is a Cell, never a bare value, and nothing is asserted "found"
// without a verbatim evidence quote from a named source block.

// found = read verbatim from a source; inferred = reasoned (lower trust);
// missing = abstained; confirmed = a human reviewer set/edited it (fully trusted).
export type FieldStatus = "found" | "missing" | "inferred" | "confirmed";
export type FieldSource = "deck" | "website" | "email" | "web" | "human";

export interface Cell<T> {
  // null whenever status === "missing"
  value: T | null;
  // found = read verbatim; inferred = reasoned (lower trust); missing = abstain
  status: FieldStatus;
  // 0-1; deterministically forced to 0 if the evidence substring check fails
  confidence: number;
  // EXACT (whitespace-normalized) substring of a source block; null when missing
  evidence: string | null;
  // which loaded source the evidence came from; null when missing
  source: FieldSource | null;
  // optional locator: slide #, page url, message-id, search-result url
  sourceRef?: string | null;
}

export interface Person {
  name: string;
  role: string | null;
  evidence: string | null;
}

// The Cell-wrapped company profile. Mirrors the company_profiles columns plus
// the high-stakes fields that live in the `fields` jsonb (and need human sign-off).
export interface CompanyProfileCells {
  company_name: Cell<string>;
  company_description: Cell<string>;
  // "we build X for Y so they can Z" — usually inferred; quotes its basis spans
  elevator_pitch: Cell<string>;
  website: Cell<string>;
  industry: Cell<string[]>;
  business_model: Cell<string>;
  stage: Cell<string>;
  location: Cell<string>;
  traction: Cell<string>;
  team: Cell<Person[]>;
  // High-stakes — require human confirmation; numbers coerced in code.
  funding_ask: Cell<string>;
  revenue: Cell<string>;
  headcount: Cell<number>;
  founded_year: Cell<number>;
}

export const PROFILE_FIELD_KEYS: (keyof CompanyProfileCells)[] = [
  "company_name",
  "company_description",
  "elevator_pitch",
  "website",
  "industry",
  "business_model",
  "stage",
  "location",
  "traction",
  "team",
  "funding_ask",
  "revenue",
  "headcount",
  "founded_year",
];

// How many of those fields actually carry a grounded value. Belongs next to any
// reported confidence, never folded into it: the extraction's overallConfidence is
// a mean over the fields that were found, so a pitch with three cells and eleven
// blanks can read 94%. Coverage is what says how thin the extraction is.
export function groundedFieldCount(cells: CompanyProfileCells): number {
  return PROFILE_FIELD_KEYS.filter((key) => {
    const cell = cells[key] as Cell<unknown> | undefined;
    return !!cell && cell.status !== "missing";
  }).length;
}

// Fields a reviewer must explicitly confirm before they're trusted (principle:
// per-field autonomy slider — auto-accept low-risk identity, gate the rest).
export const HIGH_STAKES_FIELDS: (keyof CompanyProfileCells)[] = [
  "funding_ask",
  "revenue",
  "headcount",
  "founded_year",
];

// A tagged source block fed into the extractor's context. The extractor may only
// quote evidence from these (context engineering: the right tokens, clearly labeled).
export interface SourceBlock {
  source: FieldSource;
  ref: string; // slide-N, page url, message-id, search url
  text: string;
}

export function emptyCell<T>(): Cell<T> {
  return { value: null, status: "missing", confidence: 0, evidence: null, source: null };
}

export function emptyProfile(): CompanyProfileCells {
  return {
    company_name: emptyCell<string>(),
    company_description: emptyCell<string>(),
    elevator_pitch: emptyCell<string>(),
    website: emptyCell<string>(),
    industry: emptyCell<string[]>(),
    business_model: emptyCell<string>(),
    stage: emptyCell<string>(),
    location: emptyCell<string>(),
    traction: emptyCell<string>(),
    team: emptyCell<Person[]>(),
    funding_ask: emptyCell<string>(),
    revenue: emptyCell<string>(),
    headcount: emptyCell<number>(),
    founded_year: emptyCell<number>(),
  };
}
