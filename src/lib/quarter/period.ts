// Pure quarter-period helpers shared by server and client. A "quarter" is
// identified in the URL by a slug like "2026-q1" and in the data by its
// calendar quarter-end date "2026-03-31".

export function quarterEndToSlug(periodEnd: string): string {
  const [y, m] = periodEnd.split("-").map(Number);
  return `${y}-q${Math.ceil(m / 3)}`;
}

export function slugToQuarterEnd(slug: string): string | null {
  const m = slug.match(/^(\d{4})-q([1-4])$/i);
  if (!m) return null;
  const year = Number(m[1]);
  const q = Number(m[2]);
  const endMonth = q * 3;
  const lastDay = endMonth === 3 ? 31 : endMonth === 6 ? 30 : endMonth === 9 ? 30 : 31;
  return `${year}-${String(endMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
}

export function quarterLabel(periodEnd: string): string {
  const [y, m] = periodEnd.split("-").map(Number);
  return `Q${Math.ceil(m / 3)} ${y}`;
}

// The most recently COMPLETED calendar quarter as of `todayIso` (the default
// quarter to close). `todayIso` is passed in (server components have the date).
export function latestCompletedQuarterEnd(todayIso: string): string {
  const [y, m] = todayIso.split("-").map(Number);
  const currentQ = Math.ceil(m / 3);
  const prevQ = currentQ === 1 ? 4 : currentQ - 1;
  const year = currentQ === 1 ? y - 1 : y;
  const endMonth = prevQ * 3;
  const lastDay = endMonth === 6 || endMonth === 9 ? 30 : 31;
  return `${year}-${String(endMonth).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
}
