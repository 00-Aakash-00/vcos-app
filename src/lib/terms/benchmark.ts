// The benchmark stage: pure TypeScript, zero LLM. Verified+normalized clauses go
// through the deterministic assess() rubrics in norms.ts; the sheet-level verdict
// rolls up from the severity counts. The ONLY source of "market standard" here is
// the versioned norms module.

import { clauseDef } from "./norms";
import type { Assessment, ClauseKey, ClauseRecord, TermSheetSummary } from "./types";
import { CLAUSE_KEYS } from "./types";
import type { VerifiedTermSheet } from "./verify";

function assessOne(key: ClauseKey, v: VerifiedTermSheet["clauses"][ClauseKey]): Assessment {
  const def = clauseDef(key);
  if (v.normalized === null) {
    return {
      severity: def.missingSeverity,
      walkAway: false,
      note:
        def.missingSeverity === "ok"
          ? "Not addressed in this sheet."
          : "Not addressed in this sheet; worth asking before signing.",
    };
  }
  return def.assess(v.normalized as never);
}

export function benchmarkTermSheet(verified: VerifiedTermSheet): ClauseRecord[] {
  return CLAUSE_KEYS.map((key) => {
    const def = clauseDef(key);
    const v = verified.clauses[key];
    const a = assessOne(key, v);
    return {
      clauseKey: key,
      group: def.group,
      cell: v.cell,
      normalized: v.normalized,
      severity: a.severity,
      walkAway: a.walkAway,
      explanation: null, // filled by the explain stage
      rationale: null,
      needsReview: v.needsReview,
    };
  });
}

export function summarizeTermSheet(records: ClauseRecord[]): TermSheetSummary {
  const counts = { found: 0, inferred: 0, missing: 0, confirmed: 0 };
  const flags = { info: 0, caution: 0, red_flag: 0 };
  let walkAway = false;
  for (const r of records) {
    counts[r.cell.status] += 1;
    if (r.severity !== "ok") flags[r.severity] += 1;
    if (r.walkAway) walkAway = true;
  }
  const verdict: TermSheetSummary["verdict"] = walkAway
    ? "walk"
    : flags.red_flag > 0 || flags.caution > 0
      ? "negotiate"
      : "sign";
  return { verdict, counts, flags, walkAway, headline: null };
}
