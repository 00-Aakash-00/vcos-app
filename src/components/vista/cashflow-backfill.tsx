"use client";

// The cash-flow backfill: paste the whole history out of a spreadsheet or
// type it in, split fund-level rows across the roster by commitment, and
// read the record back in sentences. The server fingerprints every row, so
// re-importing the same history is a friendly no-op.

import { Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PasteGrid } from "@/components/ui/paste-grid";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { monoFont } from "@/lib/brand-styles";
import {
  deleteFlow,
  type FlowImportReport,
  type FlowImportRow,
  importFlows,
} from "@/lib/quarter/actions";
import type { FlowRow } from "@/lib/quarter/queries";

interface BackfillLp {
  id: string;
  name: string;
  committedUsd: number;
}

type Kind = FlowRow["kind"];

interface FundLevelRow {
  kind: Kind;
  amountUsd: number;
  flowDate: string;
  memo: string | null;
}

interface ManualRow extends FundLevelRow {
  id: string;
}

const fmtUsd = (v: number) =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2021-06-15" -> "Jun 2021"
const fmtMonthYear = (iso: string) => {
  const [y, m] = iso.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
};

const KIND_LABELS: Record<Kind, string> = {
  call: "Call",
  distribution: "Distribution",
  recallable_distribution: "Recallable",
};

const KIND_OPTIONS = [
  { value: "call", label: "Capital call" },
  { value: "distribution", label: "Distribution" },
  { value: "recallable_distribution", label: "Recallable distribution" },
];

const PASTE_COLUMNS = [
  { key: "date", label: "Date" },
  { key: "type", label: "Type" },
  { key: "amount", label: "Amount" },
  { key: "lp", label: "LP" },
  { key: "memo", label: "Memo" },
];

const PASTE_HINTS: Record<string, RegExp> = {
  date: /date|day|paid|when/i,
  type: /type|kind|call|dist|recallable/i,
  amount: /amount|amt|usd|value|total|\$/i,
  lp: /^lp$|lp\s|investor|limited|partner|name/i,
  memo: /memo|note|desc|detail|ref/i,
};

// "2021-06-15" stays, "6/15/21" and "06/15/2021" normalize to ISO.
function normalizeDate(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const us = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (us && us[3].length !== 3) {
    const year = us[3].length === 2 ? `20${us[3]}` : us[3];
    return `${year}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  }
  return null;
}

// Keyword match. "Recallable" contains "call", so the specific words go first.
function normalizeKind(raw: string | null | undefined): Kind | null {
  const t = (raw ?? "").toLowerCase();
  if (/recallable|recycl/.test(t)) return "recallable_distribution";
  if (/dist/.test(t)) return "distribution";
  if (/call|capital/.test(t)) return "call";
  return null;
}

function normalizeAmount(raw: string | null | undefined): number | null {
  const t = (raw ?? "").replace(/[$,\s]/g, "");
  if (!t) return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

// A fund-level row split across the roster by commitment. Cents math: every
// LP rounds to cents and the LAST LP takes the rounding remainder, so the
// per-LP rows always sum exactly to the fund-level amount.
function expandProRata(
  row: FundLevelRow,
  lps: BackfillLp[],
  totalCommitted: number,
): FlowImportRow[] {
  const totalCents = Math.round(row.amountUsd * 100);
  let allocated = 0;
  return lps.map((lp, i) => {
    const cents =
      i === lps.length - 1
        ? totalCents - allocated
        : Math.round((totalCents * lp.committedUsd) / totalCommitted);
    allocated += cents;
    return {
      lpName: lp.name,
      kind: row.kind,
      amountUsd: cents / 100,
      flowDate: row.flowDate,
      memo: `${row.memo ?? ""} (pro-rata)`.trim(),
    };
  });
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </p>
  );
}

// Figures inside the readback sentences: always mono, always tabular.
function Num({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-black tabular-nums" style={monoFont}>
      {children}
    </span>
  );
}

export function CashflowBackfill({
  qcFundId,
  lps,
  flows,
}: {
  qcFundId: string;
  lps: BackfillLp[];
  flows: FlowRow[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"paste" | "type">("paste");
  const [gridKey, setGridKey] = useState(0);
  const [pastedRows, setPastedRows] = useState<Record<string, string>[]>([]);
  const [manualRows, setManualRows] = useState<ManualRow[]>([]);
  const [assignment, setAssignment] = useState("prorata");
  const [pending, setPending] = useState(false);
  const [report, setReport] = useState<FlowImportReport | null>(null);
  const [confirmFlow, setConfirmFlow] = useState<FlowRow | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  // The guided grid's entry row. The date carries forward after each append.
  const [entryDate, setEntryDate] = useState("");
  const [entryKind, setEntryKind] = useState<Kind>("call");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryNote, setEntryNote] = useState("");

  const totalCommitted = useMemo(() => lps.reduce((s, l) => s + l.committedUsd, 0), [lps]);

  // Pasted rows normalize on the way in. Rows that do not read as a flow
  // (no date, no type, no positive amount) are counted and left out.
  const parsedPaste = useMemo(() => {
    const withLp: FlowImportRow[] = [];
    const fundLevel: FundLevelRow[] = [];
    let leftOut = 0;
    for (const r of pastedRows) {
      const flowDate = normalizeDate(r.date);
      const kind = normalizeKind(r.type);
      const amountUsd = normalizeAmount(r.amount);
      if (!flowDate || !kind || !amountUsd) {
        leftOut++;
        continue;
      }
      const lpName = (r.lp ?? "").trim();
      const memo = (r.memo ?? "").trim() || null;
      if (lpName) withLp.push({ lpName, kind, amountUsd, flowDate, memo });
      else fundLevel.push({ kind, amountUsd, flowDate, memo });
    }
    return { withLp, fundLevel, leftOut };
  }, [pastedRows]);

  const fundLevelRows = useMemo<FundLevelRow[]>(
    () => [...parsedPaste.fundLevel, ...manualRows],
    [parsedPaste.fundLevel, manualRows],
  );

  // Rows that named an LP pass through as written (the server matches by
  // name and reports the misses, it never guesses). Fund-level rows get the
  // chosen assignment: pro-rata by commitment, or one LP for everything.
  const importRows = useMemo<FlowImportRow[]>(() => {
    const out = [...parsedPaste.withLp];
    if (fundLevelRows.length === 0 || lps.length === 0) return out;
    if (assignment === "prorata") {
      if (totalCommitted <= 0) return out;
      for (const row of fundLevelRows) out.push(...expandProRata(row, lps, totalCommitted));
    } else {
      const lp = lps.find((l) => l.id === assignment);
      if (!lp) return out;
      for (const row of fundLevelRows) {
        out.push({
          lpName: lp.name,
          kind: row.kind,
          amountUsd: row.amountUsd,
          flowDate: row.flowDate,
          memo: row.memo,
        });
      }
    }
    return out;
  }, [parsedPaste.withLp, fundLevelRows, lps, assignment, totalCommitted]);

  const hasStaged = pastedRows.length > 0 || manualRows.length > 0;

  function addManualRow() {
    const flowDate = normalizeDate(entryDate);
    const amountUsd = normalizeAmount(entryAmount);
    if (!flowDate || !amountUsd) {
      toast("A row needs a date (YYYY-MM-DD) and a positive amount.");
      return;
    }
    setManualRows((rows) => [
      ...rows,
      {
        id: crypto.randomUUID(),
        kind: entryKind,
        amountUsd,
        flowDate,
        memo: entryNote.trim() || null,
      },
    ]);
    setEntryDate(flowDate);
    setEntryAmount("");
    setEntryNote("");
  }

  async function runImport() {
    if (pending || importRows.length === 0) return;
    setPending(true);
    try {
      const result = await importFlows(qcFundId, importRows);
      if (result.ok) {
        setReport(result.data);
        setPastedRows([]);
        setManualRows([]);
        setGridKey((k) => k + 1);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function removeFlow() {
    if (!confirmFlow || deletePending) return;
    setDeletePending(true);
    try {
      const result = await deleteFlow(confirmFlow.id);
      if (result.ok) {
        toast("Removed from the record.");
        setConfirmFlow(null);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setDeletePending(false);
    }
  }

  // The readback, derived from what is already on the record.
  const callCount = flows.filter((f) => f.kind === "call").length;
  const distCount = flows.length - callCount;
  const calledTotal = flows.filter((f) => f.kind === "call").reduce((s, f) => s + f.amountUsd, 0);
  const distributedTotal = flows
    .filter((f) => f.kind !== "call")
    .reduce((s, f) => s + f.amountUsd, 0);
  const sortedDates = flows.map((f) => f.flowDate).sort();
  const firstMonth = sortedDates.length > 0 ? fmtMonthYear(sortedDates[0]) : null;
  const lastMonth =
    sortedDates.length > 0 ? fmtMonthYear(sortedDates[sortedDates.length - 1]) : null;

  const assignmentOptions = [
    { value: "prorata", label: "Split each flow across LPs by commitment (pro-rata)" },
    ...lps.map((lp) => ({ value: lp.id, label: `Assign every flow to ${lp.name}` })),
  ];

  const toggleClass = (active: boolean) =>
    `text-[11px] uppercase tracking-[0.25em] transition-colors ${
      active ? "text-black" : "text-black/40 hover:text-black/70"
    }`;

  return (
    <div className="flex flex-col gap-8">
      {/* Zone a: getting the flows in */}
      <section aria-label="Add the cash flows" className="flex flex-col gap-3">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setMode("paste")}
            className={toggleClass(mode === "paste")}
            style={monoFont}
          >
            Paste from your spreadsheet
          </button>
          <button
            type="button"
            onClick={() => setMode("type")}
            className={toggleClass(mode === "type")}
            style={monoFont}
          >
            Type it in
          </button>
        </div>

        {mode === "paste" ? (
          <PasteGrid
            key={gridKey}
            columns={PASTE_COLUMNS}
            mapHints={PASTE_HINTS}
            onRows={setPastedRows}
          />
        ) : (
          <div className="flex flex-col gap-3 border border-black/25 border-dashed p-4">
            {manualRows.length > 0 ? (
              <div className="flex flex-col">
                {manualRows.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center gap-3 border-black/10 border-b border-dashed py-1 last:border-b-0"
                  >
                    <span className="text-[11px] text-black/60 tabular-nums" style={monoFont}>
                      {r.flowDate}
                    </span>
                    <span
                      className="text-[10px] text-black/50 uppercase tracking-[0.15em]"
                      style={monoFont}
                    >
                      {KIND_LABELS[r.kind]}
                    </span>
                    {r.memo ? (
                      <span className="min-w-0 truncate text-[11px] text-black/45">{r.memo}</span>
                    ) : null}
                    <span className="ml-auto text-[11px] text-black tabular-nums" style={monoFont}>
                      {fmtUsd(r.amountUsd)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setManualRows((rows) => rows.filter((row) => row.id !== r.id))}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-black/40 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98]"
                    >
                      <X size={12} strokeWidth={1.5} aria-hidden="true" />
                      <span className="sr-only">Remove this row</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <TextField
                label="Date"
                placeholder="YYYY-MM-DD"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className="tabular-nums"
                style={monoFont}
              />
              <SelectField
                label="Type"
                options={KIND_OPTIONS}
                value={entryKind}
                onChange={(e) => setEntryKind(e.target.value as Kind)}
              />
              <TextField
                label="Amount"
                placeholder="250,000"
                value={entryAmount}
                onChange={(e) => setEntryAmount(e.target.value)}
                className="tabular-nums"
                style={monoFont}
              />
              <TextField
                label="Note"
                value={entryNote}
                onChange={(e) => setEntryNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addManualRow();
                  }
                }}
              />
            </div>
            <p className="text-[10px] text-black/40" style={monoFont}>
              Enter on the note adds the row. The date carries forward.
            </p>
          </div>
        )}

        <p className="text-black/50 text-xs leading-snug">
          Calls are money in from LPs. Distributions are money back to them.
        </p>

        {fundLevelRows.length > 0 ? (
          lps.length > 0 ? (
            <SelectField
              label="The LPs"
              options={assignmentOptions}
              value={assignment}
              onChange={(e) => setAssignment(e.target.value)}
            />
          ) : (
            <p className="text-black/50 text-xs leading-snug">
              These flows name no LP and the roster is empty. Add the LPs first, then split the
              flows across them.
            </p>
          )
        ) : null}

        {hasStaged ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-black/15 border-t border-dashed pt-3">
            <span className="text-[10px] text-black/45 tabular-nums" style={monoFont}>
              {importRows.length === 1 ? "1 flow ready" : `${importRows.length} flows ready`}
              {parsedPaste.leftOut > 0
                ? ` · ${parsedPaste.leftOut} ${
                    parsedPaste.leftOut === 1 ? "row" : "rows"
                  } left out (no date, type, or amount)`
                : ""}
            </span>
            <button
              type="button"
              disabled={pending || importRows.length === 0}
              onClick={runImport}
              className="inline-flex h-9 items-center justify-center rounded-md bg-black px-4 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {pending
                ? "Adding the flows"
                : `Add ${importRows.length} ${importRows.length === 1 ? "flow" : "flows"} to the record`}
            </button>
          </div>
        ) : null}

        {report ? (
          <div className="flex flex-col gap-1 border border-black/25 border-dashed px-4 py-3">
            <p className="text-black/70 text-xs">
              <Num>{report.inserted}</Num> added to the record.
            </p>
            {report.duplicates > 0 ? (
              <p className="text-black/50 text-xs">
                <Num>{report.duplicates}</Num> already on the record, skipped.
              </p>
            ) : null}
            {report.unmatchedLpNames.length > 0 ? (
              <p className="text-black/50 text-xs">
                These names are not on the roster: {report.unmatchedLpNames.join(", ")}.
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* Zone b: the readback */}
      <section aria-label="The record" className="flex flex-col gap-3">
        <SectionLabel>The record</SectionLabel>
        <div className="border border-black/25 border-dashed">
          <div className="px-4 py-4">
            {flows.length === 0 ? (
              <p className="text-black/60 text-sm leading-relaxed">
                Nothing on the record yet. Paste the history above and it reads back here.
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                <p className="text-black/70 text-sm leading-relaxed">
                  <Num>{callCount}</Num> capital {callCount === 1 ? "call" : "calls"} and{" "}
                  <Num>{distCount}</Num> {distCount === 1 ? "distribution" : "distributions"}{" "}
                  {firstMonth === lastMonth ? (
                    <>
                      in <Num>{firstMonth}</Num>.
                    </>
                  ) : (
                    <>
                      between <Num>{firstMonth}</Num> and <Num>{lastMonth}</Num>.
                    </>
                  )}
                </p>
                <p className="text-black/70 text-sm leading-relaxed">
                  <Num>{fmtUsd(calledTotal)}</Num> called of <Num>{fmtUsd(totalCommitted)}</Num>{" "}
                  committed. <Num>{fmtUsd(distributedTotal)}</Num> distributed.
                </p>
              </div>
            )}
          </div>

          {flows.length > 0 ? (
            <div className="max-h-80 overflow-y-auto border-black/15 border-t border-dashed">
              <table className="w-full border-collapse">
                <tbody>
                  {[...flows].reverse().map((f) => (
                    <tr
                      key={f.id}
                      className="border-black/10 border-b border-dashed last:border-b-0"
                    >
                      <td
                        className="whitespace-nowrap px-4 py-1.5 text-[11px] text-black/60 tabular-nums"
                        style={monoFont}
                      >
                        {f.flowDate}
                      </td>
                      <td className="w-full px-2 py-1.5 text-black/80 text-xs">
                        <span className="block max-w-44 truncate">{f.lpName}</span>
                      </td>
                      <td
                        className="whitespace-nowrap px-2 py-1.5 text-[10px] text-black/50 uppercase tracking-[0.15em]"
                        style={monoFont}
                      >
                        {KIND_LABELS[f.kind]}
                      </td>
                      <td
                        className="whitespace-nowrap px-2 py-1.5 text-right text-[11px] text-black tabular-nums"
                        style={monoFont}
                      >
                        {fmtUsd(f.amountUsd)}
                      </td>
                      <td className="px-2 py-1.5">
                        <span
                          className="inline-flex h-4 items-center rounded-full border border-black/30 px-1.5 text-[9px] text-black/55 uppercase tracking-[0.15em]"
                          style={monoFont}
                        >
                          {f.source}
                        </span>
                      </td>
                      <td className="px-2 py-1.5 pr-3 text-right">
                        <button
                          type="button"
                          onClick={() => setConfirmFlow(f)}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-black/40 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98]"
                        >
                          <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
                          <span className="sr-only">Remove this flow</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </section>

      <ConfirmDialog
        open={confirmFlow != null}
        onClose={() => {
          if (!deletePending) setConfirmFlow(null);
        }}
        onConfirm={removeFlow}
        title="Remove this flow"
        body={
          confirmFlow
            ? `This removes the ${fmtUsd(confirmFlow.amountUsd)} ${KIND_LABELS[
                confirmFlow.kind
              ].toLowerCase()} on ${confirmFlow.flowDate} for ${confirmFlow.lpName} from the record.`
            : ""
        }
        confirmLabel="Remove the flow"
        pending={deletePending}
        danger
      />
    </div>
  );
}
