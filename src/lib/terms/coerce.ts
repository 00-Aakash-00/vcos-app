// Deterministic coercion for term-sheet values (the thesis/inbound convention:
// anything exact is computed/validated in CODE, never trusted from the model).
// Every helper returns null for anything outside its sane range; null flows back
// to a MISSING cell rather than a fabricated number.

// $10T ceiling: comfortably above any real round, rejects nonsense.
const MAX_USD = 1e13;

export function coerceUsd(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_USD) return null;
  return Math.round(n);
}

// Percent in [0, 100]; tolerates a 0-1 fraction. Option pools above 60% of the
// cap table are nonsense, so callers can pass a tighter max.
export function coercePct(raw: unknown, max = 100): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return null;
  const pct = n > 0 && n <= 1 ? n * 100 : n;
  if (pct > max) return null;
  return Math.round(pct * 10) / 10;
}

// Liquidation-preference / participation-cap multiples: 0-10x is the sane band
// (the book's observed range tops out around 3x; 10x rejects unit confusion
// like a $2.5M preference read as a 2,500,000x multiple).
export function coerceMultiple(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 10) return null;
  return Math.round(n * 100) / 100;
}

// Small whole counts (board seats, vesting years): [0, max].
export function coerceCount(raw: unknown, max = 20): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > max) return null;
  return n;
}

// Durations in days (no-shop): 1-365.
export function coerceDays(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 1 || n > 365) return null;
  return Math.round(n);
}

// Durations in months (cliffs, acceleration credits): 0-120.
export function coerceMonths(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 120) return null;
  return Math.round(n);
}

// Redemption start measured in years from close: 1-15.
export function coerceYearsFromClose(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 1 || n > 15) return null;
  return Math.round(n);
}

export function coerceBool(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (raw === "true" || raw === "yes") return true;
  if (raw === "false" || raw === "no") return false;
  return null;
}

export function coerceText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.trim();
  return t === "" ? null : t;
}

export function coerceTextArray(raw: unknown, maxItems = 30): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => coerceText(x))
    .filter((x): x is string => x !== null)
    .slice(0, maxItems);
}

// Enum matcher: slugified exact-or-contains match against a whitelist lookup
// (the thesis matchEnum convention). Off-list values return null, never pass.
export function matchEnum<T extends string>(raw: unknown, lookup: Record<string, T>): T | null {
  if (typeof raw !== "string") return null;
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (lookup[slug]) return lookup[slug];
  for (const [variant, canonical] of Object.entries(lookup)) {
    if (variant.length >= 4 && (slug.includes(variant) || variant.includes(slug))) {
      return canonical;
    }
  }
  return null;
}
