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

// Tokens that read as numbers in prose: $1.3M, 210k, 12.5%, 14, 1,200,000.
const NUMERAL_RE = /\$?\d[\d,]*(?:\.\d+)?\s*(?:%|[kKmMbB]\b)?/g;

// Canonical forms a numeric token can take for membership checks.
function canonicalize(token: string): string[] {
  const cleaned = token.replace(/[$,\s]/g, "").toLowerCase();
  const out = new Set<string>([cleaned]);
  const m = cleaned.match(/^(\d+(?:\.\d+)?)(%|k|m|b)?$/);
  if (m) {
    const n = Number(m[1]);
    const mult = m[2] === "k" ? 1e3 : m[2] === "m" ? 1e6 : m[2] === "b" ? 1e9 : 1;
    if (m[2] && m[2] !== "%") {
      out.add(String(n * mult)); // 1.3m -> 1300000
      out.add(`${m[1]}${m[2]}`);
    } else {
      out.add(m[1]); // bare or percent: the numeric core
    }
    out.add(m[1]);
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
