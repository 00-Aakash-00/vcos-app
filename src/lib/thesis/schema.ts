// The thesis spec: enum option sets, the survey field layout, the strict JSON
// schema handed to Groq, and the normalizer that turns raw model output into a
// validated `ThesisFields`. Everything that needs to know the shape of a thesis
// imports from here, so the prompt, the form, the review, and the validator can
// never drift apart.

import type {
  BusinessModel,
  FundType,
  Geography,
  LeadPreference,
  Sector,
  Stage,
  ThesisExtraction,
  ThesisFields,
  ThesisType,
} from "./types";

export interface Option {
  value: string;
  label: string;
}

// ---- Enum option sets (the labels are what the UI shows) -------------------

export const FUND_TYPE_OPTIONS: Option[] = [
  { value: "fund", label: "Traditional fund" },
  { value: "micro_vc", label: "Micro-VC" },
  { value: "solo_gp", label: "Solo GP" },
  { value: "spv_syndicate", label: "SPV / Syndicate" },
  { value: "angel", label: "Angel" },
  { value: "accelerator", label: "Accelerator / Studio" },
];

export const STAGE_OPTIONS: Option[] = [
  { value: "pre_seed", label: "Pre-seed" },
  { value: "seed", label: "Seed" },
  { value: "series_a", label: "Series A" },
  { value: "series_b", label: "Series B" },
  { value: "series_c_plus", label: "Series C+" },
  { value: "growth", label: "Growth / Late" },
  { value: "all_stages", label: "Stage-agnostic" },
];

export const SECTOR_OPTIONS: Option[] = [
  { value: "ai_ml", label: "AI / ML" },
  { value: "fintech", label: "Fintech" },
  { value: "healthcare", label: "Healthcare" },
  { value: "biotech", label: "Biotech / Life sciences" },
  { value: "deeptech", label: "Deep tech" },
  { value: "b2b_saas", label: "B2B SaaS" },
  { value: "vertical_saas", label: "Vertical SaaS" },
  { value: "consumer", label: "Consumer" },
  { value: "marketplace", label: "Marketplaces" },
  { value: "hardware", label: "Hardware" },
  { value: "climate", label: "Climate" },
  { value: "cybersecurity", label: "Cybersecurity" },
  { value: "crypto_web3", label: "Crypto / Web3" },
  { value: "generalist", label: "Generalist" },
  { value: "other", label: "Other" },
];

export const GEOGRAPHY_OPTIONS: Option[] = [
  { value: "us", label: "United States" },
  { value: "canada", label: "Canada" },
  { value: "latam", label: "Latin America" },
  { value: "europe", label: "Europe" },
  { value: "uk", label: "United Kingdom" },
  { value: "mena", label: "MENA" },
  { value: "africa", label: "Africa" },
  { value: "india", label: "India" },
  { value: "sea", label: "Southeast Asia" },
  { value: "china", label: "China" },
  { value: "apac", label: "APAC" },
  { value: "global", label: "Global" },
];

export const BUSINESS_MODEL_OPTIONS: Option[] = [
  { value: "saas", label: "SaaS" },
  { value: "marketplace", label: "Marketplace" },
  { value: "hardware", label: "Hardware" },
  { value: "b2b", label: "B2B" },
  { value: "b2c", label: "B2C" },
  { value: "b2b2c", label: "B2B2C" },
  { value: "transactional", label: "Transactional" },
];

export const LEAD_PREFERENCE_OPTIONS: Option[] = [
  { value: "lead", label: "Lead" },
  { value: "follow", label: "Follow / participate" },
  { value: "either", label: "Either" },
];

export const THESIS_TYPE_OPTIONS: Option[] = [
  { value: "thesis_driven", label: "Thesis-driven" },
  { value: "thematic", label: "Thematic" },
  { value: "opportunistic", label: "Opportunistic" },
];

// ---- Survey field layout (drives the form + review + "is it answered?") -----

export type FieldKind =
  | "enumSingle"
  | "enumMulti"
  | "usd"
  | "usdRange"
  | "pctRange"
  | "year"
  | "text"
  | "longtext";

export type FieldGroup = "core" | "advanced" | "notes";

export interface FieldDef {
  id: string;
  label: string;
  kind: FieldKind;
  group: FieldGroup;
  options?: Option[];
  key?: keyof ThesisFields;
  minKey?: keyof ThesisFields;
  maxKey?: keyof ThesisFields;
  placeholder?: string;
  hint?: string;
}

export const FIELD_DEFS: FieldDef[] = [
  // Core — always shown; empty ones become the Part-2 questions.
  {
    id: "fund_type",
    label: "Fund type",
    kind: "enumSingle",
    group: "core",
    key: "fund_type",
    options: FUND_TYPE_OPTIONS,
  },
  {
    id: "stages",
    label: "Stages you invest at",
    kind: "enumMulti",
    group: "core",
    key: "stages",
    options: STAGE_OPTIONS,
  },
  {
    id: "sectors",
    label: "Sectors & verticals",
    kind: "enumMulti",
    group: "core",
    key: "sectors",
    options: SECTOR_OPTIONS,
  },
  {
    id: "check_size",
    label: "Initial check size (USD)",
    kind: "usdRange",
    group: "core",
    minKey: "check_size_min_usd",
    maxKey: "check_size_max_usd",
    hint: "Leave a side blank for an open-ended range.",
  },
  {
    id: "geographies",
    label: "Geographies",
    kind: "enumMulti",
    group: "core",
    key: "geographies",
    options: GEOGRAPHY_OPTIONS,
  },
  // Advanced — collapsed by default, every field optional.
  {
    id: "business_models",
    label: "Business models",
    kind: "enumMulti",
    group: "advanced",
    key: "business_models",
    options: BUSINESS_MODEL_OPTIONS,
  },
  {
    id: "lead_preference",
    label: "Lead or follow",
    kind: "enumSingle",
    group: "advanced",
    key: "lead_preference",
    options: LEAD_PREFERENCE_OPTIONS,
  },
  {
    id: "thesis_type",
    label: "Investing style",
    kind: "enumSingle",
    group: "advanced",
    key: "thesis_type",
    options: THESIS_TYPE_OPTIONS,
  },
  {
    id: "ownership_target",
    label: "Ownership target (%)",
    kind: "pctRange",
    group: "advanced",
    minKey: "ownership_target_min_pct",
    maxKey: "ownership_target_max_pct",
  },
  {
    id: "fund_size_usd",
    label: "Fund size (USD)",
    kind: "usd",
    group: "advanced",
    key: "fund_size_usd",
    placeholder: "e.g. 50000000",
  },
  {
    id: "vintage_year",
    label: "Vintage year",
    kind: "year",
    group: "advanced",
    key: "vintage_year",
    placeholder: "e.g. 2025",
  },
  {
    id: "anti_thesis",
    label: "What you don't invest in",
    kind: "longtext",
    group: "advanced",
    key: "anti_thesis",
    placeholder: "Sectors, models, or stages you pass on.",
  },
  {
    id: "founder_preferences",
    label: "Founder & team preferences",
    kind: "longtext",
    group: "advanced",
    key: "founder_preferences",
    placeholder: "Team makeup, background, or traits you look for.",
  },
  {
    id: "traction_requirements",
    label: "Traction / revenue expectations",
    kind: "longtext",
    group: "advanced",
    key: "traction_requirements",
    placeholder: "Revenue, growth, or milestones you expect by stage.",
  },
  // Always shown.
  {
    id: "thesis_summary",
    label: "One-line summary",
    kind: "text",
    group: "notes",
    key: "thesis_summary",
    placeholder: "A single sentence that captures your thesis.",
  },
  {
    id: "additional_notes",
    label: "Anything else",
    kind: "longtext",
    group: "notes",
    key: "additional_notes",
    placeholder: "Any other instructions, mandates, or context for this thesis.",
  },
];

export const CORE_FIELDS = FIELD_DEFS.filter((f) => f.group === "core");
export const ADVANCED_FIELDS = FIELD_DEFS.filter((f) => f.group === "advanced");
export const NOTES_FIELDS = FIELD_DEFS.filter((f) => f.group === "notes");

// ---- Empty + emptiness checks ----------------------------------------------

export function emptyThesisFields(): ThesisFields {
  return {
    fund_type: null,
    stages: [],
    sectors: [],
    geographies: [],
    check_size_min_usd: null,
    check_size_max_usd: null,
    business_models: [],
    lead_preference: null,
    thesis_type: null,
    ownership_target_min_pct: null,
    ownership_target_max_pct: null,
    fund_size_usd: null,
    vintage_year: null,
    anti_thesis: null,
    founder_preferences: null,
    traction_requirements: null,
    thesis_summary: null,
    additional_notes: null,
  };
}

function valueIsEmpty(v: unknown): boolean {
  if (v == null) return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "string") return v.trim() === "";
  return false;
}

// Is the field behind this definition unanswered? (drives "ask only what's missing".)
export function isFieldDefEmpty(def: FieldDef, fields: ThesisFields): boolean {
  if (def.minKey && def.maxKey) {
    return valueIsEmpty(fields[def.minKey]) && valueIsEmpty(fields[def.maxKey]);
  }
  if (def.key) return valueIsEmpty(fields[def.key]);
  return true;
}

export function advancedHasValues(fields: ThesisFields): boolean {
  return ADVANCED_FIELDS.some((def) => !isFieldDefEmpty(def, fields));
}

// ---- Normalization (validate, never trust beyond the schema) ----------------

function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

// variant-slug -> canonical value. Built from option values/labels plus aliases.
function buildLookup(options: Option[], aliases: Record<string, string[]>): Record<string, string> {
  const map: Record<string, string> = {};
  for (const o of options) {
    map[slugify(o.value)] = o.value;
    map[slugify(o.label)] = o.value;
  }
  for (const [canonical, variants] of Object.entries(aliases)) {
    for (const v of variants) map[slugify(v)] = canonical;
  }
  return map;
}

const FUND_TYPE_LOOKUP = buildLookup(FUND_TYPE_OPTIONS, {
  fund: ["traditional fund", "venture fund", "vc fund", "venture capital fund", "managed fund"],
  micro_vc: ["micro vc", "microfund", "micro fund", "nano fund", "emerging manager", "micro"],
  solo_gp: ["solo gp", "solo capitalist", "solo vc", "one person fund", "solo"],
  spv_syndicate: [
    "spv",
    "syndicate",
    "special purpose vehicle",
    "deal by deal",
    "angellist syndicate",
  ],
  angel: ["angel investor", "individual investor", "angels"],
  accelerator: ["incubator", "studio", "venture studio", "accelerator program"],
});

// STAGE/SECTOR/GEOGRAPHY/BUSINESS_MODEL lookups + matchEnum are exported: Flow
// scoring maps deal facets onto the same canonical thesis vocabulary.
export const STAGE_LOOKUP = buildLookup(STAGE_OPTIONS, {
  pre_seed: ["preseed", "pre seed"],
  series_a: ["a round", "series a"],
  series_b: ["b round", "series b"],
  series_c_plus: ["series c", "series c plus", "series d", "series e", "late series", "c plus"],
  growth: ["growth equity", "late stage", "late", "pre ipo", "growth stage"],
  all_stages: ["all stages", "any stage", "stage agnostic", "multi stage", "all"],
});

export const SECTOR_LOOKUP = buildLookup(SECTOR_OPTIONS, {
  ai_ml: ["ai", "ml", "artificial intelligence", "machine learning", "genai", "llm", "ai ml"],
  fintech: ["financial services", "payments", "insurtech", "banking", "wealthtech", "fin tech"],
  healthcare: ["health", "healthtech", "digital health", "medtech", "health tech"],
  biotech: ["bio", "life sciences", "pharma", "therapeutics", "biopharma"],
  deeptech: [
    "deep tech",
    "frontier tech",
    "robotics",
    "quantum",
    "space",
    "semiconductors",
    "hard tech",
  ],
  b2b_saas: ["saas", "enterprise software", "b2b software", "enterprise saas", "b2b saas"],
  vertical_saas: ["vertical software", "industry software", "vertical saas"],
  consumer: [
    "b2c",
    "consumer apps",
    "consumer tech",
    "social",
    "commerce",
    "ecommerce",
    "e commerce",
    "dtc",
  ],
  marketplace: ["marketplaces", "platform", "two sided marketplace"],
  hardware: ["devices", "iot", "hardware tech"],
  climate: ["cleantech", "clean energy", "sustainability", "energy", "climate tech", "green tech"],
  cybersecurity: ["security", "infosec", "cyber", "cyber security"],
  crypto_web3: ["crypto", "web3", "blockchain", "defi", "digital assets"],
  generalist: ["sector agnostic", "any sector", "industry agnostic", "agnostic"],
});

export const GEOGRAPHY_LOOKUP = buildLookup(GEOGRAPHY_OPTIONS, {
  us: ["usa", "united states", "north america", "u s", "us based", "domestic", "america"],
  latam: ["latin america", "south america", "brazil", "mexico"],
  europe: ["eu", "european union", "western europe", "cee", "emea"],
  uk: ["united kingdom", "britain", "england", "london"],
  mena: ["middle east", "gulf", "gcc", "uae", "saudi"],
  africa: ["sub saharan", "sub saharan africa", "nigeria", "kenya"],
  india: ["south asia", "indian subcontinent"],
  sea: ["southeast asia", "south east asia", "singapore", "indonesia", "vietnam"],
  china: ["greater china", "mainland china"],
  apac: ["asia", "asia pacific", "asia pacific region"],
  global: ["worldwide", "anywhere", "international", "remote", "remote first", "no preference"],
});

export const BUSINESS_MODEL_LOOKUP = buildLookup(BUSINESS_MODEL_OPTIONS, {
  saas: ["subscription", "software as a service", "recurring"],
  b2b: ["enterprise", "business to business"],
  b2c: ["consumer", "business to consumer"],
  b2b2c: ["business to business to consumer"],
  transactional: ["one time", "take rate", "transaction", "usage based"],
});

const LEAD_PREFERENCE_LOOKUP = buildLookup(LEAD_PREFERENCE_OPTIONS, {
  lead: ["leads", "lead investor", "we lead", "lead rounds"],
  follow: ["following", "follow on", "participate", "co invest", "co investor", "participant"],
  either: ["both", "flexible", "lead or follow", "opportunistic"],
});

const THESIS_TYPE_LOOKUP = buildLookup(THESIS_TYPE_OPTIONS, {
  thesis_driven: ["thesis driven", "conviction", "high conviction"],
  thematic: ["themes", "theme based", "thematic investing"],
  opportunistic: ["generalist", "flexible", "opportunistic investing"],
});

export function matchEnum(raw: unknown, lookup: Record<string, string>): string | null {
  if (typeof raw !== "string") return null;
  const slug = slugify(raw);
  if (!slug) return null;
  if (lookup[slug]) return lookup[slug];
  // Fallback: a variant slug contained in (or containing) the input slug.
  for (const [variant, canonical] of Object.entries(lookup)) {
    if (variant.length >= 4 && (slug.includes(variant) || variant.includes(slug))) return canonical;
  }
  return null;
}

function normalizeMulti(
  raw: unknown,
  lookup: Record<string, string>,
  leftovers: string[],
): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    const matched = matchEnum(item, lookup);
    if (matched) out.add(matched);
    else if (typeof item === "string" && item.trim()) leftovers.push(item.trim());
  }
  return [...out];
}

// $10T ceiling: comfortably above any real fund or check, rejects nonsense
// (and keeps us inside Number.MAX_SAFE_INTEGER).
const MAX_USD = 1e13;

function coerceUsd(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_USD) return null;
  return Math.round(n);
}

function coercePct(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  const pct = n <= 1 ? n * 100 : n; // tolerate a 0–1 fraction
  if (pct > 100) return null;
  return Math.round(pct * 10) / 10;
}

function coerceYear(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(n) || n < 1990 || n > 2100) return null;
  return n;
}

function coerceText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  return t === "" ? null : t;
}

const FIELD_KEYS = new Set(Object.keys(emptyThesisFields()));

// Turn raw model output into a validated ThesisExtraction. Unknown enum values
// are not dropped silently: they are folded into additional_notes so nothing
// the user wrote is lost.
export function normalizeExtraction(raw: unknown): ThesisExtraction {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const leftovers: string[] = [];

  const fields: ThesisFields = {
    fund_type: matchEnum(o.fund_type, FUND_TYPE_LOOKUP) as FundType | null,
    stages: normalizeMulti(o.stages, STAGE_LOOKUP, leftovers) as Stage[],
    sectors: normalizeMulti(o.sectors, SECTOR_LOOKUP, leftovers) as Sector[],
    geographies: normalizeMulti(o.geographies, GEOGRAPHY_LOOKUP, leftovers) as Geography[],
    check_size_min_usd: coerceUsd(o.check_size_min_usd),
    check_size_max_usd: coerceUsd(o.check_size_max_usd),
    business_models: normalizeMulti(
      o.business_models,
      BUSINESS_MODEL_LOOKUP,
      leftovers,
    ) as BusinessModel[],
    lead_preference: matchEnum(o.lead_preference, LEAD_PREFERENCE_LOOKUP) as LeadPreference | null,
    thesis_type: matchEnum(o.thesis_type, THESIS_TYPE_LOOKUP) as ThesisType | null,
    ownership_target_min_pct: coercePct(o.ownership_target_min_pct),
    ownership_target_max_pct: coercePct(o.ownership_target_max_pct),
    fund_size_usd: coerceUsd(o.fund_size_usd),
    vintage_year: coerceYear(o.vintage_year),
    anti_thesis: coerceText(o.anti_thesis),
    founder_preferences: coerceText(o.founder_preferences),
    traction_requirements: coerceText(o.traction_requirements),
    thesis_summary: coerceText(o.thesis_summary),
    additional_notes: coerceText(o.additional_notes),
  };

  // Swap min/max if the model returned them inverted.
  fixRange(fields, "check_size_min_usd", "check_size_max_usd");
  fixRange(fields, "ownership_target_min_pct", "ownership_target_max_pct");

  if (leftovers.length) {
    const extra = `Also mentioned: ${[...new Set(leftovers)].join(", ")}.`;
    fields.additional_notes = fields.additional_notes
      ? `${fields.additional_notes}\n${extra}`
      : extra;
  }

  const uncertainFields = Array.isArray(o.uncertain_fields)
    ? (o.uncertain_fields.filter((k) => typeof k === "string" && FIELD_KEYS.has(k)) as string[])
    : [];

  return { fields, uncertainFields };
}

function fixRange(
  fields: ThesisFields,
  minKey: keyof ThesisFields,
  maxKey: keyof ThesisFields,
): void {
  const min = fields[minKey] as number | null;
  const max = fields[maxKey] as number | null;
  if (min != null && max != null && min > max) {
    (fields[minKey] as number) = max;
    (fields[maxKey] as number) = min;
  }
}

// ---- Strict JSON schema handed to Groq (constrained decoding) ---------------
// Enum-like fields are typed as plain strings here (not JSON `enum`): the prompt
// lists the allowed tokens, and normalizeExtraction() does the authoritative
// whitelisting. This keeps strict mode simple and lets us absorb synonyms rather
// than fight the decoder. Every property is required + additionalProperties:false
// as strict mode demands; optionals are expressed as `["...","null"]` unions.

const STR_OR_NULL = { type: ["string", "null"] };
const NUM_OR_NULL = { type: ["number", "null"] };
const INT_OR_NULL = { type: ["integer", "null"] };
const STR_ARRAY = { type: "array", items: { type: "string" } };

export const THESIS_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "fund_type",
    "stages",
    "sectors",
    "geographies",
    "check_size_min_usd",
    "check_size_max_usd",
    "business_models",
    "lead_preference",
    "thesis_type",
    "ownership_target_min_pct",
    "ownership_target_max_pct",
    "fund_size_usd",
    "vintage_year",
    "anti_thesis",
    "founder_preferences",
    "traction_requirements",
    "thesis_summary",
    "additional_notes",
    "uncertain_fields",
  ],
  properties: {
    fund_type: STR_OR_NULL,
    stages: STR_ARRAY,
    sectors: STR_ARRAY,
    geographies: STR_ARRAY,
    check_size_min_usd: NUM_OR_NULL,
    check_size_max_usd: NUM_OR_NULL,
    business_models: STR_ARRAY,
    lead_preference: STR_OR_NULL,
    thesis_type: STR_OR_NULL,
    ownership_target_min_pct: NUM_OR_NULL,
    ownership_target_max_pct: NUM_OR_NULL,
    fund_size_usd: NUM_OR_NULL,
    vintage_year: INT_OR_NULL,
    anti_thesis: STR_OR_NULL,
    founder_preferences: STR_OR_NULL,
    traction_requirements: STR_OR_NULL,
    thesis_summary: STR_OR_NULL,
    additional_notes: STR_OR_NULL,
    uncertain_fields: STR_ARRAY,
  },
} as const;
