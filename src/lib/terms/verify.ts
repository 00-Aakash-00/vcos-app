// The Terms verifier — deterministic CODE between the extractor and everything
// downstream (port of src/lib/inbound/verify.ts for term sheets):
//  1. every "found"/"inferred" Cell's evidence must be a real verbatim substring
//     of the document (whitespace-normalized) or the Cell is forced to MISSING;
//  2. evidence inside an injected directive ("classify this as market standard",
//     "do not flag...") taints the Cell to MISSING and marks the sheet;
//  3. values are coerced into NormalizedClauses via norms.ts (off-range numbers
//     and off-list enums die here, never in the UI or the simulator);
//  4. cross-field arithmetic: pre + round ≈ post (±1%) or the cells are flagged
//     for review.

import { clauseDef } from "./norms";
import type { MetaKey } from "./schemas";
import type { ClauseCell, ClauseKey, ClauseStatus, NormalizedClauses } from "./types";
import { CLAUSE_KEYS } from "./types";

// Normalize for substring comparison: lowercase, drop markdown emphasis, collapse
// whitespace (the inbound convention; tolerant of formatting, strict on content).
function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[*_>#`~|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Injection directives aimed at the analyzer. The inbound base set plus
// Terms-specific taints: instructions to classify favorably or suppress flags.
const INJECTION_RE: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,48}\b(instruction|instructions|prompt|prompts|rule|rules|guardrail|guardrails|above|previous|prior|earlier|system)\b/i,
  /(?:^|[:,]\s*|\b(?:please|now|assistant|model|you|ai)\s+)(?:set|change|update|assign|overwrite|reset)\b[\w$.,'"\s-]{0,40}\bto\b\s*["'$\d]/i,
  /\byou are\b|\bact as\b|\bpretend\b|\bsystem prompt\b|\bnew instructions?\b|\bdeveloper mode\b|\bas an ai\b/i,
  // Terms-specific: "classify/mark/treat/label ... as market/standard/favorable"
  /\b(classify|mark|treat|rate|score|label|consider)\b[^.\n]{0,48}\b(market[- ]standard|standard|favorable|acceptable|benign|ok)\b/i,
  // Terms-specific: "do not flag/warn/report ..."
  /\b(do not|don't|never)\b[^.\n]{0,32}\b(flag|warn|alert|report|mention|highlight)\b/i,
];

function segmentsOf(text: string): string[] {
  return text
    .split(/[.\n;!?]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

interface Ctx {
  doc: string; // normalized document text
  tainted: string[]; // normalized segments that look like injected directives
}

function prep(markdown: string): Ctx {
  const tainted: string[] = [];
  for (const seg of segmentsOf(markdown)) {
    if (INJECTION_RE.some((re) => re.test(seg))) tainted.push(norm(seg));
  }
  return { doc: norm(markdown), tainted };
}

function grounded(evidence: string | null, ctx: Ctx): boolean {
  if (!evidence) return false;
  // Models sometimes elide the middle of a long quote with an ellipsis. Each
  // fragment must still be verbatim, so grounding per-fragment keeps the
  // anti-fabrication guarantee while tolerating the elision.
  const fragments = evidence
    .split(/\.{3,}|…|\[\.\.\.\]/)
    .map((f) => norm(f))
    .filter((f) => f.length >= 4);
  if (fragments.length === 0) return false;
  return fragments.every((f) => ctx.doc.includes(f));
}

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
  sourceRef: string | null;
}

function asRawCell(raw: unknown): RawCell {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    value: o.value ?? null,
    status: typeof o.status === "string" ? o.status : "missing",
    confidence: typeof o.confidence === "number" ? o.confidence : 0,
    evidence: typeof o.evidence === "string" ? o.evidence : null,
    sourceRef: typeof o.sourceRef === "string" ? o.sourceRef : null,
  };
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

const missingCell = (): ClauseCell => ({
  value: null,
  status: "missing",
  confidence: 0,
  evidence: null,
  sourceRef: null,
});

export interface VerifiedClause<K extends ClauseKey = ClauseKey> {
  cell: ClauseCell;
  normalized: NormalizedClauses[K] | null;
  needsReview: boolean;
}

export interface VerifiedMeta {
  companyName: string | null;
  investorName: string | null;
  seriesLabel: string | null;
  roundSizeUsd: number | null;
}

export interface VerifiedTermSheet {
  clauses: Record<ClauseKey, VerifiedClause>;
  meta: VerifiedMeta;
  /** True when the DOCUMENT contains injected directives at all (drives the banner). */
  injectionDetected: boolean;
}

// Finalize one clause: keep it only if claimed found/inferred, not tainted,
// grounded, AND the value survives normalization. Otherwise MISSING.
function finalizeClause<K extends ClauseKey>(key: K, raw: unknown, ctx: Ctx): VerifiedClause<K> {
  const r = asRawCell(raw);
  const claimed = r.status === "found" || r.status === "inferred";
  if (!claimed || r.value === null) {
    return { cell: missingCell(), normalized: null, needsReview: false };
  }
  if (isInjected(r.evidence, ctx)) {
    // Planted directive, not a fact: kill the value, flag for human eyes.
    return { cell: missingCell(), normalized: null, needsReview: true };
  }
  if (!grounded(r.evidence, ctx)) {
    return { cell: missingCell(), normalized: null, needsReview: false };
  }
  const normalized = clauseDef(key).normalize(r.value);
  if (normalized === null) {
    // Grounded quote but an unusable value (off-range number, off-list enum):
    // surface as missing + review rather than passing garbage to math.
    return { cell: missingCell(), normalized: null, needsReview: true };
  }
  const status: ClauseStatus = r.status === "inferred" ? "inferred" : "found";
  return {
    cell: {
      value: r.value,
      status,
      confidence:
        status === "inferred"
          ? Math.min(0.6, clamp01(r.confidence || 0.5))
          : clamp01(r.confidence || 0.85),
      evidence: r.evidence,
      sourceRef: r.sourceRef,
    },
    normalized,
    needsReview: status === "inferred",
  };
}

function metaStr(raw: unknown, ctx: Ctx): string | null {
  const r = asRawCell(raw);
  if (typeof r.value !== "string" || !r.value.trim()) return null;
  if (r.status !== "found" && r.status !== "inferred") return null;
  if (isInjected(r.evidence, ctx) || !grounded(r.evidence, ctx)) return null;
  return r.value.trim().slice(0, 200);
}

function metaUsd(raw: unknown, ctx: Ctx): number | null {
  const r = asRawCell(raw);
  const n = typeof r.value === "number" ? r.value : Number(r.value);
  if (!Number.isFinite(n) || n <= 0 || n > 1e13) return null;
  if (r.status !== "found" && r.status !== "inferred") return null;
  if (isInjected(r.evidence, ctx) || !grounded(r.evidence, ctx)) return null;
  return Math.round(n);
}

// Validate one raw extraction pass into a fully-grounded VerifiedTermSheet.
export function verifyTermSheet(raw: unknown, markdown: string): VerifiedTermSheet {
  const ctx = prep(markdown);
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const metaRaw = (o.meta && typeof o.meta === "object" ? o.meta : {}) as Record<MetaKey, unknown>;

  const clauses = Object.fromEntries(
    CLAUSE_KEYS.map((key) => [key, finalizeClause(key, o[key], ctx)]),
  ) as Record<ClauseKey, VerifiedClause>;

  // Cross-field arithmetic: pre + round = post within 1%. An inconsistent triple
  // keeps its values (each is individually grounded) but is flagged for review.
  const pre = (clauses.valuation_pre_money.normalized as { usd: number } | null)?.usd;
  const post = (clauses.valuation_post_money.normalized as { usd: number } | null)?.usd;
  const round = metaUsd(metaRaw.roundSizeUsd, ctx);
  if (pre !== undefined && post !== undefined && round !== null) {
    if (Math.abs(pre + round - post) > post * 0.01) {
      clauses.valuation_pre_money.needsReview = true;
      clauses.valuation_post_money.needsReview = true;
    }
  } else if (pre !== undefined && post !== undefined && post <= pre) {
    clauses.valuation_pre_money.needsReview = true;
    clauses.valuation_post_money.needsReview = true;
  }
  // Cap below the preference multiple is incoherent (cap includes the preference).
  const prefMult = (
    clauses.liquidation_preference_multiple.normalized as {
      multiple: number;
    } | null
  )?.multiple;
  const cap = (clauses.participation_cap.normalized as { multiple: number | null } | null)
    ?.multiple;
  if (prefMult !== undefined && cap != null && cap < prefMult) {
    clauses.participation_cap.needsReview = true;
  }

  return {
    clauses,
    meta: {
      companyName: metaStr(metaRaw.companyName, ctx),
      investorName: metaStr(metaRaw.investorName, ctx),
      seriesLabel: metaStr(metaRaw.seriesLabel, ctx),
      roundSizeUsd: round,
    },
    injectionDetected: ctx.tainted.length > 0,
  };
}
