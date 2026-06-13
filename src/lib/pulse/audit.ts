// Brief audits: pure code gates between generated prose and the partner's
// eyes. The quote audit extends Flow's citation audit (every double-quoted
// span must ground verbatim in verified material); the numeral audit goes
// further — every NUMBER in a Pulse brief must trace to the display-rounded
// audit reference, the ledger, a flag, a date, or a verified evidence quote.
// A failed audit triggers one constrained repair, then the deterministic
// template. A fabricated number never ships.

import { quoteGrounds, quoteGroundsInLine, quoteTainted } from "@/lib/inbound/verify";

export interface AuditResult {
  ok: boolean;
  failures: string[];
}

// ---- quote audit ---------------------------------------------------------------------

const QUOTED_SPAN_RE = /"([^"\n]{4,300})"/g;

export function auditQuotes(prose: string, corpus: string[], tainted: string[]): AuditResult {
  const failures: string[] = [];
  for (const m of prose.matchAll(QUOTED_SPAN_RE)) {
    const span = m[1];
    const grounds = quoteGrounds(span, corpus) || quoteGroundsInLine(span, corpus);
    if (!grounds || quoteTainted(span, tainted)) failures.push(span);
  }
  return { ok: failures.length === 0, failures };
}

// ---- numeral audit -------------------------------------------------------------------

// Tokens that read as numbers in prose: $1.3M, 210k, 12.5%, 2.4x, 14, 1,200,000.
// The trailing 'x' is a multiple (MOIC/DPI/TVPI) and MUST be captured: without
// it, a fabricated "3x" would tokenize as a bare "3" and slip through the
// small-integer skip in auditNumerals, shipping an invented multiple.
const NUMERAL_RE = /\$?\d[\d,]*(?:\.\d+)?\s*(?:%|[xX]\b|[kKmMbB]\b)?/g;

// Canonical forms a numeric token can take for membership checks. Decimals are
// normalized ("2.40" -> "2.4") so equivalent forms compare equal. A multiple
// ("x") stays anchored to "{core}x" and is NOT reduced to its bare core: that
// keeps legit multiples grounding against the rendered "X.XXx" table cells
// while a fabricated "3x" can no longer ground against an unrelated bare "3".
function canonicalize(token: string): string[] {
  const cleaned = token.replace(/[$,\s]/g, "").toLowerCase();
  const out = new Set<string>([cleaned]);
  const m = cleaned.match(/^(\d+(?:\.\d+)?)(%|x|k|m|b)?$/);
  if (m) {
    const core = String(Number(m[1])); // "2.40" -> "2.4"
    const suffix = m[2];
    if (suffix === "k" || suffix === "m" || suffix === "b") {
      const mult = suffix === "k" ? 1e3 : suffix === "m" ? 1e6 : 1e9;
      out.add(String(Number(m[1]) * mult)); // 1.3m -> 1300000
      out.add(`${core}${suffix}`); // normalized "1.3m"
    } else if (suffix === "x") {
      out.add(`${core}x`); // "2.40x" -> "2.4x"; never the bare "2.4"
    } else {
      out.add(core); // bare number or percent: the numeric core
    }
  }
  return [...out];
}

// Build the allowed set from verified material. Every entry is canonicalized
// the same way prose tokens are.
export function buildAllowedNumerals(opts: {
  /** brief_audit_ref display values: "$1.3M", "210k", "12 months", "10%". */
  auditRef: Record<string, string>;
  /** Raw ledger/computed numbers. */
  values: number[];
  /** ISO dates whose parts may appear in prose (years, months, days). */
  dates: string[];
  /** Verified evidence quotes; any number inside them is legitimate. */
  evidence: string[];
}): Set<string> {
  const allowed = new Set<string>();
  const addToken = (token: string) => {
    for (const c of canonicalize(token)) allowed.add(c);
  };
  const harvest = (text: string) => {
    for (const m of text.matchAll(NUMERAL_RE)) addToken(m[0]);
  };

  for (const v of Object.values(opts.auditRef)) harvest(v);
  for (const v of opts.values) {
    addToken(String(v));
    // Display roundings the model may legitimately echo: 1316000 -> 1.3M-ish
    if (Math.abs(v) >= 1e6) addToken(`${(Math.round(v / 1e5) / 10).toString()}m`);
    if (Math.abs(v) >= 1e3 && Math.abs(v) < 1e6) addToken(`${Math.round(v / 1e3)}k`);
    if (!Number.isInteger(v)) addToken(String(Math.round(v)));
  }
  for (const d of opts.dates) {
    const m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) continue;
    allowed.add(m[1]); // year
    allowed.add(String(Number(m[2]))); // month number
    allowed.add(String(Number(m[3]))); // day
    allowed.add(d.slice(0, 10));
  }
  for (const e of opts.evidence) harvest(e);
  return allowed;
}

export function auditNumerals(prose: string, allowed: Set<string>): AuditResult {
  const failures: string[] = [];
  for (const m of prose.matchAll(NUMERAL_RE)) {
    const token = m[0].trim();
    // Skip bare small integers 0-12 (ordinals, "two of three", list numbering)
    // and ISO date fragments the date pass already covers.
    const bare = token.replace(/[$,\s]/g, "");
    if (/^\d{1,2}$/.test(bare) && Number(bare) <= 12) continue;
    const ok = canonicalize(token).some((c) => allowed.has(c));
    if (!ok) failures.push(token);
  }
  return { ok: failures.length === 0, failures };
}

// Recommendation-drift lint for everything Pulse generates: flags state facts,
// briefs describe, chase emails request. None of them advise. (The pass-note
// BANNED_RE doctrine, tuned for portfolio surfaces.)
export const PULSE_BANNED_RE =
  /\brecommend|\byou should\b|\bshould (?:raise|cut|sell|bridge|exit|wind|shut)\b|\bwrite[- ]off\b|\bwinner\b|\bloser\b|\bmust (?:raise|cut|sell)\b|\bour AI\b|\bAI[- ](?:analysis|review|system|tool|generated)\b|algorithm|\bscore\b|[{}<>]/i;

export function lintPulseProse(prose: string): boolean {
  if (!prose.trim()) return false;
  if (PULSE_BANNED_RE.test(prose)) return false;
  if (prose.includes("—")) return false;
  return true;
}
