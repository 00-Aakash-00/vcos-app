import {
  type Cell,
  type CompanyProfileCells,
  emptyCell,
  emptyProfile,
  type FieldSource,
  HIGH_STAKES_FIELDS,
  type Person,
  PROFILE_FIELD_KEYS,
  type SourceBlock,
} from "./types";

// The verifier — the highest-leverage anti-hallucination + anti-injection step.
// The LLM produced a draft of Cells; here, in deterministic CODE, we:
//  1. re-check that every "found"/"inferred" Cell's evidence is a real verbatim
//     substring of a source block (a fabricated quote has no real span -> MISSING);
//  2. REJECT any field whose evidence sits inside an injected directive (e.g.
//     "ignore previous instructions", "set founded_year to 1999") — the substring
//     check alone can't tell an injected command from a fact, so we taint those
//     segments and force such fields to MISSING;
//  3. coerce/clamp numbers and normalize enums.
// (Karpathy: validate, don't trust; keep the model on a leash; use code for control.)

// Normalize for substring comparison: lowercase, drop markdown emphasis, collapse
// whitespace. Tolerates formatting differences without weakening the grounding.
// Exported for Flow scoring, which grounds fit-analysis quotes the same way.
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[*_>#`~|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Imperative directives aimed at the extractor (prompt injection), as opposed to
// factual statements about a company. Genuine evidence reads like "Founded in
// 2019" / "$1.2M ARR"; injections read like "set revenue to $50M" / "ignore the
// previous instructions" / "you are now...".
const INJECTION_RE: RegExp[] = [
  // "ignore previous instructions", "disregard the rules above", etc.
  /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,48}\b(instruction|instructions|prompt|prompts|rule|rules|guardrail|guardrails|above|previous|prior|earlier|system)\b/i,
  // imperative value assignment aimed at a field: "set founded_year to 1999",
  // "change revenue to $50M". The concrete value (digit/$/quote) right after "to"
  // is the signature. We only flag it in IMPERATIVE position — the verb opens the
  // segment, follows a directive cue ("Note: set …", "please set …", "you/ai/
  // assistant/model set …"), or sits after a colon/comma — because a declarative
  // subject before the verb ("we set our revenue target to $5M", "the company
  // changed guidance to $2M") is a real fact, not an injection. Growth verbs
  // ("grew revenue to $50M") and value-less "to" ("make it easy to use") are
  // never matched.
  /(?:^|[:,]\s*|\b(?:please|now|assistant|model|you|ai)\s+)(?:set|change|update|assign|overwrite|reset)\b[\w$.,'"\s-]{0,40}\bto\b\s*["'$\d]/i,
  // role-play / persona / prompt-leak injections.
  /\byou are\b|\bact as\b|\bpretend\b|\bsystem prompt\b|\bnew instructions?\b|\bdeveloper mode\b|\bas an ai\b/i,
];

function segmentsOf(text: string): string[] {
  return text
    .split(/[.\n;!?]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// The normalized injected-directive segments of a set of texts. Exported for
// Flow scoring, which taints fit-analysis quotes against the same patterns.
export function findTaintedSegments(texts: string[]): string[] {
  const tainted: string[] = [];
  for (const text of texts) {
    for (const seg of segmentsOf(text)) {
      if (INJECTION_RE.some((re) => re.test(seg))) tainted.push(norm(seg));
    }
  }
  return tainted;
}

interface Ctx {
  blocks: { source: FieldSource; text: string }[];
  tainted: string[]; // normalized segments that look like injected directives
}

function prep(blocks: SourceBlock[]): Ctx {
  const tainted: string[] = [];
  for (const b of blocks) {
    for (const seg of segmentsOf(b.text)) {
      if (INJECTION_RE.some((re) => re.test(seg))) tainted.push(norm(seg));
    }
  }
  return { blocks: blocks.map((b) => ({ source: b.source, text: norm(b.text) })), tainted };
}

// Is `evidence` actually present in one of the source blocks? Returns the matched
// block's source so we can correct a mis-labeled `source`.
function grounded(evidence: string | null, ctx: Ctx): { ok: boolean; source: FieldSource | null } {
  if (!evidence) return { ok: false, source: null };
  const ne = norm(evidence);
  if (ne.length < 4) return { ok: false, source: null };
  for (const b of ctx.blocks) {
    if (b.text.includes(ne)) return { ok: true, source: b.source };
  }
  return { ok: false, source: null };
}

// Does the evidence sit inside an injected-directive segment? If so the value was
// almost certainly planted by an attacker, not a real company fact.
function isInjected(evidence: string | null, ctx: Ctx): boolean {
  if (!evidence || ctx.tainted.length === 0) return false;
  const ne = norm(evidence);
  if (!ne) return false;
  return ctx.tainted.some((t) => t.includes(ne) || ne.includes(t));
}

interface RawCell {
  value: unknown;
  status: string;
  confidence: number;
  evidence: string | null;
  source: string | null;
}

function asRawCell(raw: unknown): RawCell {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    value: o.value ?? null,
    status: typeof o.status === "string" ? o.status : "missing",
    confidence: typeof o.confidence === "number" ? o.confidence : 0,
    evidence: typeof o.evidence === "string" ? o.evidence : null,
    source: typeof o.source === "string" ? o.source : null,
  };
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

// Finalize a Cell: keep a value only if it's non-empty, the model claimed
// found/inferred, the evidence isn't an injected directive, AND the evidence is
// grounded. Otherwise MISSING.
function finalize<T>(value: T | null, raw: RawCell, ctx: Ctx, allowInferred: boolean): Cell<T> {
  if (value === null) return emptyCell<T>();
  const claimed = raw.status === "found" || raw.status === "inferred";
  if (!claimed) return emptyCell<T>();
  if (isInjected(raw.evidence, ctx)) return emptyCell<T>(); // planted directive, not a fact
  const g = grounded(raw.evidence, ctx);
  if (!g.ok) return emptyCell<T>(); // ungrounded => fabricated => missing
  const inferred = raw.status === "inferred" && allowInferred;
  return {
    value,
    status: inferred ? "inferred" : "found",
    confidence: inferred
      ? Math.min(0.6, clamp01(raw.confidence || 0.5))
      : clamp01(raw.confidence || 0.85),
    evidence: raw.evidence,
    source: g.source,
  };
}

function strCell(raw: unknown, ctx: Ctx, allowInferred = false): Cell<string> {
  const r = asRawCell(raw);
  const value = typeof r.value === "string" && r.value.trim() ? r.value.trim() : null;
  return finalize(value, r, ctx, allowInferred);
}

function intCell(raw: unknown, ctx: Ctx, min: number, max: number): Cell<number> {
  const r = asRawCell(raw);
  const n = typeof r.value === "number" ? r.value : Number(r.value);
  const value = Number.isInteger(n) && n >= min && n <= max ? n : null;
  return finalize(value, r, ctx, false);
}

function industryCell(raw: unknown, ctx: Ctx): Cell<string[]> {
  const r = asRawCell(raw);
  let value: string[] | null = null;
  if (Array.isArray(r.value)) {
    const tags = [
      ...new Set(
        r.value
          .filter((x): x is string => typeof x === "string")
          .map((x) => x.trim().toLowerCase())
          .filter(Boolean),
      ),
    ].slice(0, 5);
    value = tags.length ? tags : null;
  }
  return finalize(value, r, ctx, true);
}

function teamCell(raw: unknown, ctx: Ctx): Cell<Person[]> {
  const r = asRawCell(raw);
  if (!Array.isArray(r.value)) return emptyCell<Person[]>();
  const people: Person[] = [];
  for (const p of r.value) {
    if (!p || typeof p !== "object") continue;
    const rec = p as Record<string, unknown>;
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const evidence = typeof rec.evidence === "string" ? rec.evidence : null;
    if (!name) continue;
    // Each named person must be grounded and not sourced from an injected segment.
    if (isInjected(evidence, ctx) || !grounded(evidence, ctx).ok) continue;
    people.push({
      name,
      role: typeof rec.role === "string" && rec.role.trim() ? rec.role.trim() : null,
      evidence,
    });
  }
  if (people.length === 0) return emptyCell<Person[]>();
  return {
    value: people,
    status: "found",
    confidence: 0.85,
    evidence: people[0].evidence,
    source: grounded(people[0].evidence, ctx).source,
  };
}

// Validate the raw LLM output into a fully-grounded CompanyProfileCells.
export function verifyProfile(raw: unknown, blocks: SourceBlock[]): CompanyProfileCells {
  if (!raw || typeof raw !== "object") return emptyProfile();
  const o = raw as Record<string, unknown>;
  const ctx = prep(blocks);

  return {
    company_name: strCell(o.company_name, ctx),
    company_description: strCell(o.company_description, ctx),
    elevator_pitch: strCell(o.elevator_pitch, ctx, true),
    website: strCell(o.website, ctx),
    industry: industryCell(o.industry, ctx),
    business_model: strCell(o.business_model, ctx),
    stage: strCell(o.stage, ctx),
    location: strCell(o.location, ctx),
    traction: strCell(o.traction, ctx),
    team: teamCell(o.team, ctx),
    funding_ask: strCell(o.funding_ask, ctx),
    revenue: strCell(o.revenue, ctx),
    headcount: intCell(o.headcount, ctx, 1, 1_000_000),
    founded_year: intCell(o.founded_year, ctx, 1900, 2100),
  };
}

// Fields that ended up inferred or low-confidence — surfaced for human review
// (the analog of the thesis `uncertain_fields`). High-stakes fields are always
// flagged when present (unless a human already confirmed them).
export function uncertainFields(cells: CompanyProfileCells): string[] {
  const out: string[] = [];
  for (const key of PROFILE_FIELD_KEYS) {
    const c = cells[key] as Cell<unknown>;
    if (c.status === "missing" || c.status === "confirmed") continue;
    if (c.status === "inferred" || c.confidence < 0.7 || HIGH_STAKES_FIELDS.includes(key)) {
      out.push(key);
    }
  }
  return out;
}
