"use client";

import { monoFont } from "@/lib/brand-styles";
import type { TermSheetClauseRow } from "@/lib/terms/queries";
import type { ClauseGroup } from "@/lib/terms/types";
import { ClauseCard } from "./clause-card";

const GROUPS: { key: ClauseGroup; label: string }[] = [
  { key: "economics", label: "Economics" },
  { key: "control", label: "Control" },
  { key: "other", label: "Other terms" },
];

// Order within a group: flagged first (severity rank), then found, then missing.
const SEVERITY_RANK: Record<string, number> = { red_flag: 0, caution: 1, info: 2, ok: 3 };

function sortClauses(rows: TermSheetClauseRow[]): TermSheetClauseRow[] {
  return [...rows].sort((a, b) => {
    const missA = a.cell.status === "missing" ? 1 : 0;
    const missB = b.cell.status === "missing" ? 1 : 0;
    if (missA !== missB) return missA - missB;
    return (SEVERITY_RANK[a.severity] ?? 4) - (SEVERITY_RANK[b.severity] ?? 4);
  });
}

// The clause ledger: economics / control / other, dashed section frames,
// flagged clauses surfaced to the top of each group.
export function ClauseLedger({ clauses }: { clauses: TermSheetClauseRow[] }) {
  return (
    <div className="flex flex-col gap-8">
      {GROUPS.map(({ key, label }) => {
        const rows = sortClauses(clauses.filter((c) => c.group === key));
        if (rows.length === 0) return null;
        const flagged = rows.filter(
          (c) => c.severity === "red_flag" || c.severity === "caution",
        ).length;
        return (
          <section key={key} aria-label={label}>
            <div className="mb-2 flex items-baseline justify-between">
              <h2
                className="text-[10px] uppercase tracking-[0.25em] text-black/45"
                style={monoFont}
              >
                {label}
              </h2>
              <span className="text-[10px] text-black/35 tabular-nums" style={monoFont}>
                {flagged > 0 ? `${flagged} flagged · ` : ""}
                {rows.length} clauses
              </span>
            </div>
            <div className="border border-black/25 border-dashed">
              {rows.map((c) => (
                <ClauseCard key={c.clauseKey} clause={c} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
