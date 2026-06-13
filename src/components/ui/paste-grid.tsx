"use client";

// A reusable paste-to-table primitive. Copy rows out of any spreadsheet,
// paste them here, correct the guessed column mapping, and the mapped rows
// stream out through onRows on every change. No parsing library.

import { ClipboardPaste } from "lucide-react";
import { useState } from "react";
import { monoFont } from "@/lib/brand-styles";

export interface PasteGridColumn {
  key: string;
  label: string;
}

interface PasteGridProps {
  columns: PasteGridColumn[];
  /** Target key -> pattern, tried against the header cell, then the data cells. */
  mapHints: Record<string, RegExp>;
  onRows: (rows: Record<string, string>[]) => void;
}

interface ParsedRow {
  id: string;
  cells: string[];
}

interface SourceColumn {
  id: string;
  header: string | null;
  target: string; // "" = skip this column
}

// Built-in shape fallbacks: dates and money are the two column shapes a
// spreadsheet always carries, even without a header row.
const DATE_LIKE = /^\d{4}-\d{2}-\d{2}$|\d{1,2}\/\d{1,2}\/\d{2,4}/;
const MONEY_LIKE = /[$,]|^\d+(\.\d+)?$/;

const parsesAsValue = (cell: string) => {
  const t = cell.trim();
  if (!t) return false;
  if (DATE_LIKE.test(t)) return true;
  return /\d/.test(t) && Number.isFinite(Number(t.replace(/[$,\s]/g, "")));
};

// A header row is a row where no cell parses as a number or a date.
const isHeaderRow = (cells: string[]) =>
  cells.some((c) => c.trim() !== "") && !cells.some(parsesAsValue);

// Pre-guess each source column: the header cell against the hints first,
// then the first data cells against the hints, then the built-in shapes.
// Each target key is assigned at most once.
function guessTargets(
  columns: PasteGridColumn[],
  mapHints: Record<string, RegExp>,
  header: string[] | null,
  rows: string[][],
  colCount: number,
): string[] {
  const used = new Set<string>();
  const targets: string[] = [];
  for (let i = 0; i < colCount; i++) {
    let target = "";
    const headerCell = (header?.[i] ?? "").trim();
    if (headerCell) {
      for (const c of columns) {
        if (!used.has(c.key) && mapHints[c.key]?.test(headerCell)) {
          target = c.key;
          break;
        }
      }
    }
    if (!target) {
      const samples = rows
        .slice(0, 5)
        .map((r) => (r[i] ?? "").trim())
        .filter(Boolean);
      if (samples.length > 0) {
        for (const c of columns) {
          const hint = mapHints[c.key];
          if (!used.has(c.key) && hint && samples.every((s) => hint.test(s))) {
            target = c.key;
            break;
          }
        }
        if (!target && samples.every((s) => DATE_LIKE.test(s))) {
          target = columns.find((c) => !used.has(c.key) && /date|day/i.test(c.key))?.key ?? "";
        }
        if (!target && samples.every((s) => MONEY_LIKE.test(s))) {
          target =
            columns.find((c) => !used.has(c.key) && /amount|usd|money|value/i.test(c.key))?.key ??
            "";
        }
      }
    }
    if (target) used.add(target);
    targets.push(target);
  }
  return targets;
}

function buildRows(rows: ParsedRow[], sourceColumns: SourceColumn[]): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  for (const r of rows) {
    const row: Record<string, string> = {};
    let hasValue = false;
    sourceColumns.forEach((col, i) => {
      if (!col.target) return;
      const cell = (r.cells[i] ?? "").trim();
      row[col.target] = cell;
      if (cell) hasValue = true;
    });
    if (hasValue) out.push(row);
  }
  return out;
}

export function PasteGrid({ columns, mapHints, onRows }: PasteGridProps) {
  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [sourceColumns, setSourceColumns] = useState<SourceColumn[]>([]);

  function handlePaste(e: React.ClipboardEvent<HTMLDivElement>) {
    const text = e.clipboardData.getData("text/plain");
    if (!text.trim()) return;
    e.preventDefault();

    // TSV first (a spreadsheet copy is always tab-separated); commas when no tabs.
    const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim() !== "");
    if (lines.length === 0) return;
    const delimiter = lines.some((l) => l.includes("\t")) ? "\t" : ",";
    const parsed = lines.map((l) => l.split(delimiter).map((c) => c.trim()));

    const hasHeader = isHeaderRow(parsed[0]) && parsed.length > 1;
    const header = hasHeader ? parsed[0] : null;
    const data = hasHeader ? parsed.slice(1) : parsed;
    const colCount = Math.max(...parsed.map((r) => r.length));
    const targets = guessTargets(columns, mapHints, header, data, colCount);

    const nextColumns: SourceColumn[] = targets.map((target, i) => ({
      id: crypto.randomUUID(),
      header: header?.[i] ?? null,
      target,
    }));
    const nextRows: ParsedRow[] = data.map((cells) => ({ id: crypto.randomUUID(), cells }));
    setSourceColumns(nextColumns);
    setRows(nextRows);
    onRows(buildRows(nextRows, nextColumns));
  }

  // A target maps to one source column at a time; picking it elsewhere frees it.
  function remap(colId: string, target: string) {
    const next = sourceColumns.map((col) =>
      col.id === colId
        ? { ...col, target }
        : target !== "" && col.target === target
          ? { ...col, target: "" }
          : col,
    );
    setSourceColumns(next);
    onRows(buildRows(rows, next));
  }

  function clear() {
    setRows([]);
    setSourceColumns([]);
    onRows([]);
  }

  return (
    <div onPaste={handlePaste}>
      {rows.length === 0 ? (
        <button
          type="button"
          onClick={(e) => e.currentTarget.focus()}
          className="flex w-full flex-col items-center gap-2 border border-black/25 border-dashed px-6 py-10 text-center outline-none transition-colors hover:border-black/45 focus:border-black/60"
        >
          <ClipboardPaste aria-hidden="true" className="h-4 w-4 text-black/45" strokeWidth={1.5} />
          <span className="text-black/70 text-sm">
            Copy the rows from your spreadsheet and paste them here.
          </span>
          <span className="text-[10px] uppercase tracking-[0.25em] text-black/35" style={monoFont}>
            Columns in any order
          </span>
        </button>
      ) : (
        <div className="flex flex-col gap-2 border border-black/25 border-dashed p-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[10px] text-black/45 tabular-nums" style={monoFont}>
              {rows.length === 1 ? "1 row" : `${rows.length} rows`}
              {rows.length > 5 ? " · first 5 shown" : ""}
            </span>
            <button
              type="button"
              onClick={clear}
              className="text-black/55 text-xs font-medium transition-colors hover:text-black"
            >
              Clear
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {sourceColumns.map((col, i) => (
                    <th
                      key={col.id}
                      className="border-black/15 border-b border-dashed px-1 pb-1.5 text-left align-bottom font-normal"
                    >
                      <select
                        value={col.target}
                        onChange={(e) => remap(col.id, e.target.value)}
                        aria-label={
                          col.header ? `Map the ${col.header} column` : `Map column ${i + 1}`
                        }
                        className="h-6 w-full min-w-24 appearance-none border border-black/25 border-dashed bg-transparent px-1.5 text-[10px] text-black/70 uppercase tracking-[0.15em] outline-none transition-colors focus:border-black/40"
                        style={monoFont}
                      >
                        {columns.map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.label}
                          </option>
                        ))}
                        <option value="">Skip this column</option>
                      </select>
                      {col.header ? (
                        <span
                          className="mt-1 block truncate text-[9px] text-black/35"
                          style={monoFont}
                        >
                          {col.header}
                        </span>
                      ) : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 5).map((row) => (
                  <tr
                    key={row.id}
                    className="border-black/10 border-b border-dashed last:border-b-0"
                  >
                    {sourceColumns.map((col, i) => (
                      <td
                        key={col.id}
                        className={`whitespace-nowrap px-1.5 py-1 text-[11px] leading-[12px] tabular-nums ${
                          col.target ? "text-black/75" : "text-black/30"
                        }`}
                        style={monoFont}
                      >
                        {row.cells[i] ?? ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
