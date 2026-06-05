"use client";

import { useState } from "react";
import { monoFont } from "@/lib/brand-styles";
import type { TabularSheet, TabularStructured } from "@/lib/clarity/documents/tabular";

// A cell that reads as a number / percent / currency gets right-aligned tabular-nums;
// text (and ISO dates) stay left-aligned.
function isNumeric(s: string): boolean {
  return s !== "" && /^[-+]?\$?[\d,]*\.?\d+%?$/.test(s.trim());
}

// Drop a midnight time component from an ISO datetime (2025-03-31T00:00:00 -> 2025-03-31).
function display(s: string): string {
  return s.replace(/T00:00:00(\.0+)?$/, "");
}

// The real header row has the most DISTINCT labels (a merged banner repeats one value),
// mirroring the detection in the extractor so the preview matches the parsed view.
function headerRowIndex(rows: string[][]): number {
  const look = Math.min(8, rows.length);
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < look; i++) {
    const score = new Set(rows[i].filter((c) => c !== "")).size;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

function SheetGrid({ sheet }: { sheet: TabularSheet }) {
  const rows = sheet.rows;
  if (rows.length === 0) {
    return <p className="px-1 py-6 text-sm text-black/45">This sheet is empty.</p>;
  }
  const h = headerRowIndex(rows);
  const ncol = sheet.n_cols || Math.max(...rows.map((r) => r.length));
  const header = rows[h];
  const body = rows.slice(h + 1);
  const captions = rows
    .slice(0, h)
    .map((r) => r.filter((c, i) => c !== "" && r.indexOf(c) === i).join("  "))
    .filter(Boolean);

  return (
    <div className="flex flex-col">
      {captions.length > 0 ? (
        <div className="mb-2 flex flex-col gap-0.5">
          {captions.map((c) => (
            <span key={c} className="text-[11px] text-black/50" style={monoFont}>
              {c}
            </span>
          ))}
        </div>
      ) : null}
      <div className="max-h-[68dvh] overflow-auto border border-dashed border-black/25">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-background">
            <tr className="border-black/25 border-b border-dashed bg-black/[0.02]">
              {Array.from({ length: ncol }).map((_, c) => (
                <th
                  // biome-ignore lint/suspicious/noArrayIndexKey: column index is the stable identity here
                  key={c}
                  className="whitespace-nowrap border-black/15 border-r border-dashed px-3 py-2 text-left text-[10px] text-black/45 uppercase tracking-[0.15em]"
                  style={monoFont}
                >
                  {display(header[c] ?? "")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((r, ri) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: row order is the stable identity
              <tr key={ri} className="hover:bg-black/[0.015]">
                {Array.from({ length: ncol }).map((_, c) => {
                  const v = r[c] ?? "";
                  return (
                    <td
                      // biome-ignore lint/suspicious/noArrayIndexKey: column index is stable
                      key={c}
                      className={`whitespace-nowrap border-black/10 border-t border-r border-dashed px-3 py-1.5 tabular-nums ${
                        isNumeric(v) ? "text-right text-black/80" : "text-left text-black/70"
                      }`}
                    >
                      {display(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sheet.truncated ? (
        <p className="mt-2 text-[11px] text-black/45" style={monoFont}>
          Showing first {body.length} of {sheet.n_rows} rows. Open the original for the full sheet.
        </p>
      ) : null}
    </div>
  );
}

// Renders a parsed spreadsheet: a sheet tab bar (multi-sheet workbooks) over a brand
// table of the exact cells.
export function SheetTable({ structured }: { structured: TabularStructured }) {
  const sheets = structured.sheets;
  const [active, setActive] = useState(0);
  if (sheets.length === 0) {
    return <p className="px-1 py-6 text-sm text-black/45">No readable spreadsheet content.</p>;
  }
  const current = sheets[Math.min(active, sheets.length - 1)];

  return (
    <div className="flex flex-col">
      {sheets.length > 1 ? (
        <div className="mb-3 flex shrink-0 gap-1 overflow-x-auto border-black/10 border-b border-dashed">
          {sheets.map((s, i) => (
            <button
              key={s.name}
              type="button"
              onClick={() => setActive(i)}
              className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-[11px] uppercase tracking-[0.15em] transition-colors ${
                i === active
                  ? "border-black text-black"
                  : "border-transparent text-black/40 hover:text-black/70"
              }`}
              style={monoFont}
            >
              {s.name}
              {s.hidden ? <span className="ml-1 text-black/30 normal-case">(hidden)</span> : null}
            </button>
          ))}
        </div>
      ) : null}
      <SheetGrid key={current.name} sheet={current} />
    </div>
  );
}
