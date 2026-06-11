// The verification boundary for scoring (the inbound/verify.ts doctrine applied
// to fit analysis): every model-claimed quote must be a verbatim substring of
// the right corpus, must not sit inside an injected directive, and every
// model-claimed enum must be on the canonical whitelist. Anything that fails
// degrades to unknown/abstention in CODE — never to a mismatch, never silently.

import type { CompanyProfileCells } from "@/lib/inbound/types";
import { PROFILE_FIELD_KEYS } from "@/lib/inbound/types";
import { findTaintedSegments, norm } from "@/lib/inbound/verify";
import type { ThesisFields } from "@/lib/thesis/types";

// A corpus = the normalized texts a quote may ground against, plus the tainted
// (injected-directive) segments quotes must not sit inside.
export interface QuoteCorpus {
  texts: string[]; // normalized
  tainted: string[]; // normalized injected segments
}

function collectProfileTexts(cells: CompanyProfileCells | null): string[] {
  if (!cells) return [];
  const out: string[] = [];
  for (const key of PROFILE_FIELD_KEYS) {
    const cell = cells[key];
    if (typeof cell.value === "string" && cell.value.trim()) out.push(cell.value);
    if (Array.isArray(cell.value)) {
      for (const item of cell.value) {
        if (typeof item === "string" && item.trim()) out.push(item);
        else if (item && typeof item === "object") {
          const p = item as { name?: unknown; role?: unknown };
          if (typeof p.name === "string" && p.name.trim()) out.push(p.name);
          if (typeof p.role === "string" && p.role.trim()) out.push(p.role);
        }
      }
    }
    if (typeof cell.value === "number") out.push(String(cell.value));
    if (cell.evidence) out.push(cell.evidence);
  }
  return out;
}

// The deal-side corpus: verified cell values + their evidence quotes. The raw
// deck/email markdown is deliberately NOT included — the scorer never sees it,
// so a quote can only ground against already-verified content.
export function profileCorpus(cells: CompanyProfileCells | null): QuoteCorpus {
  const raw = collectProfileTexts(cells);
  return { texts: raw.map(norm), tainted: findTaintedSegments(raw) };
}

function collectThesisTexts(fields: ThesisFields, rawThesis: string): string[] {
  const out: string[] = [];
  if (rawThesis.trim()) out.push(rawThesis);
  for (const key of [
    "anti_thesis",
    "founder_preferences",
    "traction_requirements",
    "thesis_summary",
    "additional_notes",
  ] as const) {
    const v = fields[key];
    if (typeof v === "string" && v.trim()) out.push(v);
  }
  return out;
}

// The thesis-side corpus: the raw thesis plus its free-text fields. The thesis
// is the user's own words, but it arrived through extraction too — taint it the
// same way for symmetry.
export function thesisCorpus(fields: ThesisFields, rawThesis: string): QuoteCorpus {
  const raw = collectThesisTexts(fields, rawThesis);
  return { texts: raw.map(norm), tainted: findTaintedSegments(raw) };
}

// Is the quote a real verbatim (whitespace/markdown-normalized) substring of the
// corpus, outside any injected-directive segment?
export function quoteGrounds(quote: string | null | undefined, corpus: QuoteCorpus): boolean {
  if (!quote) return false;
  const nq = norm(quote);
  if (nq.length < 4) return false;
  if (corpus.tainted.some((t) => t.includes(nq) || nq.includes(t))) return false;
  return corpus.texts.some((t) => t.includes(nq));
}

// Whitelist gate for model-mapped enums (the canonical option values from
// thesis/schema.ts are the only legal outputs).
export function onWhitelist<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}
