// Display helpers shared by the survey, the review screen, and the settings
// editor. Money is shown compact in chips/summaries and with full separators
// inside inputs.

import {
  BUSINESS_MODEL_OPTIONS,
  FUND_TYPE_OPTIONS,
  GEOGRAPHY_OPTIONS,
  LEAD_PREFERENCE_OPTIONS,
  type Option,
  SECTOR_OPTIONS,
  STAGE_OPTIONS,
  THESIS_TYPE_OPTIONS,
} from "./schema";
import type { ThesisFields } from "./types";

export function formatUsdCompact(n: number): string {
  if (n >= 1_000_000_000) return `$${trim(n / 1_000_000_000)}B`;
  if (n >= 1_000_000) return `$${trim(n / 1_000_000)}M`;
  if (n >= 1_000) return `$${trim(n / 1_000)}K`;
  return `$${n}`;
}

function trim(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, "");
}

export function formatUsdFull(n: number): string {
  return `$${n.toLocaleString("en-US")}`;
}

export function formatUsdRange(min: number | null, max: number | null): string | null {
  if (min != null && max != null) return `${formatUsdCompact(min)} – ${formatUsdCompact(max)}`;
  if (min != null) return `${formatUsdCompact(min)}+`;
  if (max != null) return `Up to ${formatUsdCompact(max)}`;
  return null;
}

export function formatPctRange(min: number | null, max: number | null): string | null {
  if (min != null && max != null) return `${trim(min)}% – ${trim(max)}%`;
  if (min != null) return `${trim(min)}%+`;
  if (max != null) return `Up to ${trim(max)}%`;
  return null;
}

const LABEL_LOOKUPS: Record<string, Option[]> = {
  fund_type: FUND_TYPE_OPTIONS,
  stages: STAGE_OPTIONS,
  sectors: SECTOR_OPTIONS,
  geographies: GEOGRAPHY_OPTIONS,
  business_models: BUSINESS_MODEL_OPTIONS,
  lead_preference: LEAD_PREFERENCE_OPTIONS,
  thesis_type: THESIS_TYPE_OPTIONS,
};

export function labelOf(field: keyof ThesisFields, value: string): string {
  const opts = LABEL_LOOKUPS[field as string];
  return opts?.find((o) => o.value === value)?.label ?? value;
}
