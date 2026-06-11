// Content fingerprints: a score is a cache of f(profile, thesis, rubric).
// sha256 over stable-stringified scoring-relevant content, so timestamp churn
// without a content change is a no-op and every trigger is safe to over-fire.

import { createHash } from "node:crypto";
import type { CompanyProfileCells } from "@/lib/inbound/types";
import { PROFILE_FIELD_KEYS } from "@/lib/inbound/types";
import type { ThesisFields } from "@/lib/thesis/types";

// JSON.stringify with recursively sorted object keys (stable under key reorder).
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

export function thesisFingerprint(fields: ThesisFields, rawThesis: string): string {
  return sha256(stableStringify({ fields, rawThesis }));
}

// Only {value, status} per cell: evidence/confidence edits don't change what a
// score is computed from.
export function profileFingerprint(cells: CompanyProfileCells | null): string {
  const slim: Record<string, { value: unknown; status: string }> = {};
  if (cells) {
    for (const key of PROFILE_FIELD_KEYS) {
      const cell = cells[key];
      slim[key] = { value: cell.value, status: cell.status };
    }
  }
  return sha256(stableStringify(slim));
}
