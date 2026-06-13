"use client";

import { ChevronDown, Pencil, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { monoFont } from "@/lib/brand-styles";
import { addLps, deleteLp, type LpRosterRow, updateLp } from "@/lib/quarter/actions";
import type { LpWithTotals } from "@/lib/quarter/queries";

// Shared column template so the header, rows, staged rows, and the entry grid
// all line up: Name / Kind / Commitment / Called so far / actions.
const GRID =
  "grid grid-cols-[minmax(150px,2fr)_minmax(120px,1fr)_minmax(120px,1fr)_minmax(110px,1fr)_92px] items-center";

const INPUT =
  "h-7 w-full border border-dashed border-black/25 bg-transparent px-2 text-xs text-black outline-none transition-colors placeholder:text-black/35 focus:border-black/40 disabled:opacity-50";

const ICON_BUTTON =
  "inline-flex h-6 w-6 items-center justify-center rounded-md text-black/45 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45";

const KIND_LABELS: Record<LpWithTotals["kind"], string> = {
  individual: "Individual",
  institution: "Institution",
  fund_of_funds: "Fund of funds",
  gp_commit: "GP commitment",
};

const KIND_OPTIONS = (Object.keys(KIND_LABELS) as LpWithTotals["kind"][]).map((value) => ({
  value,
  label: KIND_LABELS[value],
}));

const fmtUsd = (v: number) =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// "6,000,000", "$6000000", "6000000" all read as 6000000.
function parseAmount(raw: string): number {
  const cleaned = raw.replace(/[$,\s]/g, "");
  return cleaned === "" ? Number.NaN : Number(cleaned);
}

// Dense inline select for the Kind cell (the full SelectField is too tall here).
function KindSelect({
  value,
  onChange,
  ariaLabel,
  onKeyDown,
}: {
  value: LpRosterRow["kind"];
  onChange: (kind: LpRosterRow["kind"]) => void;
  ariaLabel: string;
  onKeyDown?: (e: React.KeyboardEvent) => void;
}) {
  return (
    <div className="relative">
      <select
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value as LpRosterRow["kind"])}
        onKeyDown={onKeyDown}
        className="h-7 w-full appearance-none border border-dashed border-black/25 bg-transparent pr-7 pl-2 text-xs text-black outline-none transition-colors focus:border-black/40 disabled:opacity-50"
      >
        {KIND_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={12}
        strokeWidth={1.5}
        aria-hidden="true"
        className="-translate-y-1/2 pointer-events-none absolute top-1/2 right-2 text-black/40"
      />
    </div>
  );
}

// The row in edit mode: the same grid, inputs in place. Mounted only while
// editing, so state initializes fresh from the LP every time.
function EditRow({
  lp,
  busy,
  saving,
  onCancel,
  onSave,
}: {
  lp: LpWithTotals;
  busy: boolean;
  saving: boolean;
  onCancel: () => void;
  onSave: (patch: { name: string; kind: LpRosterRow["kind"]; committedUsd: number }) => void;
}) {
  const [name, setName] = useState(lp.name);
  const [kind, setKind] = useState<LpRosterRow["kind"]>(lp.kind);
  const [commitment, setCommitment] = useState(String(lp.committedUsd));

  const amount = parseAmount(commitment);
  const ok = name.trim() !== "" && Number.isFinite(amount) && amount > 0;

  // Esc anywhere in the row's fields abandons the edit.
  function cancelOnEscape(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      onCancel();
    }
  }

  return (
    <div className={`${GRID} border-b border-dashed border-black/15`}>
      <div className="px-3 py-1">
        <input
          aria-label="Name"
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={cancelOnEscape}
          className={INPUT}
        />
      </div>
      <div className="px-3 py-1">
        <KindSelect value={kind} onChange={setKind} ariaLabel="Kind" onKeyDown={cancelOnEscape} />
      </div>
      <div className="px-3 py-1">
        <input
          aria-label="Commitment"
          value={commitment}
          disabled={busy}
          inputMode="decimal"
          onChange={(e) => setCommitment(e.target.value)}
          onKeyDown={cancelOnEscape}
          className={`${INPUT} text-right tabular-nums`}
          style={monoFont}
        />
      </div>
      <span className="px-3 py-1 text-right text-xs text-black/60 tabular-nums" style={monoFont}>
        {fmtUsd(lp.called)}
      </span>
      <span className="flex items-center justify-end gap-1 px-2 py-1">
        <button
          type="button"
          disabled={!ok || busy}
          onClick={() => onSave({ name: name.trim(), kind, committedUsd: amount })}
          className="inline-flex h-6 items-center rounded-md bg-black px-2 font-medium text-[11px] text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {saving ? "Saving" : "Save"}
        </button>
        <button type="button" disabled={busy} onClick={onCancel} className={ICON_BUTTON}>
          <X size={13} strokeWidth={1.5} aria-hidden="true" />
          <span className="sr-only">Cancel editing {lp.name}</span>
        </button>
      </span>
    </div>
  );
}

// The LP roster: a dense editable table. Existing rows edit inline and delete
// behind a confirm. New rows stage locally, then one click writes them all.
export function LpRosterEditor({ qcFundId, roster }: { qcFundId: string; roster: LpWithTotals[] }) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<LpWithTotals | null>(null);
  const [staged, setStaged] = useState<(LpRosterRow & { localId: string })[]>([]);
  const [pending, setPending] = useState<"save" | "delete" | "add" | null>(null);

  const [entryName, setEntryName] = useState("");
  const [entryKind, setEntryKind] = useState<LpRosterRow["kind"]>("institution");
  const [entryCommitment, setEntryCommitment] = useState("");
  const entryNameRef = useRef<HTMLInputElement>(null);

  const entryAmount = parseAmount(entryCommitment);
  const entryReady = entryName.trim() !== "" && Number.isFinite(entryAmount) && entryAmount > 0;

  const totalCount = roster.length + staged.length;
  const totalCommitted =
    roster.reduce((s, lp) => s + lp.committedUsd, 0) +
    staged.reduce((s, r) => s + r.committedUsd, 0);

  function stageEntry() {
    if (!entryReady) return;
    setStaged((s) => [
      ...s,
      {
        localId: crypto.randomUUID(),
        name: entryName.trim(),
        kind: entryKind,
        committedUsd: entryAmount,
      },
    ]);
    setEntryName("");
    setEntryCommitment("");
    entryNameRef.current?.focus();
  }

  async function saveLp(
    lpId: string,
    patch: { name: string; kind: LpRosterRow["kind"]; committedUsd: number },
  ) {
    if (pending) return;
    setPending("save");
    try {
      const result = await updateLp(lpId, patch);
      if (result.ok) {
        toast("LP updated.");
        setEditingId(null);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(null);
    }
  }

  async function removeLp() {
    if (!confirmDelete || pending) return;
    setPending("delete");
    try {
      const result = await deleteLp(confirmDelete.id);
      if (result.ok) {
        toast(`${confirmDelete.name} removed from the roster.`);
        setConfirmDelete(null);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(null);
    }
  }

  async function addStaged() {
    if (pending || staged.length === 0) return;
    setPending("add");
    try {
      const result = await addLps(
        qcFundId,
        staged.map((r) => ({ name: r.name, kind: r.kind, committedUsd: r.committedUsd })),
      );
      if (result.ok) {
        toast(result.data === 1 ? "1 LP added." : `${result.data} LPs added.`);
        setStaged([]);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="overflow-x-auto border border-dashed border-black/25 bg-background">
      <div className="min-w-[640px]">
        {/* Mono header */}
        <div className={`${GRID} border-b border-dashed border-black/25`} style={monoFont}>
          <span className="px-3 py-2 text-[10px] uppercase tracking-[0.2em] text-black/45">
            Name
          </span>
          <span className="px-3 py-2 text-[10px] uppercase tracking-[0.2em] text-black/45">
            Kind
          </span>
          <span className="px-3 py-2 text-right text-[10px] uppercase tracking-[0.2em] text-black/45">
            Commitment
          </span>
          <span className="px-3 py-2 text-right text-[10px] uppercase tracking-[0.2em] text-black/45">
            Called so far
          </span>
          <span />
        </div>

        {/* Existing roster */}
        {roster.map((lp) =>
          editingId === lp.id ? (
            <EditRow
              key={lp.id}
              lp={lp}
              busy={pending != null}
              saving={pending === "save"}
              onCancel={() => setEditingId(null)}
              onSave={(patch) => saveLp(lp.id, patch)}
            />
          ) : (
            <div key={lp.id} className={`${GRID} border-b border-dashed border-black/15`}>
              <span className="truncate px-3 py-1.5 font-medium text-black text-xs">{lp.name}</span>
              <span className="truncate px-3 py-1.5 text-black/60 text-xs">
                {KIND_LABELS[lp.kind]}
              </span>
              <span
                className="px-3 py-1.5 text-right text-black text-xs tabular-nums"
                style={monoFont}
              >
                {fmtUsd(lp.committedUsd)}
              </span>
              <span
                className="px-3 py-1.5 text-right text-black/60 text-xs tabular-nums"
                style={monoFont}
              >
                {fmtUsd(lp.called)}
              </span>
              <span className="flex items-center justify-end gap-0.5 px-2 py-1">
                <button
                  type="button"
                  disabled={pending != null}
                  onClick={() => setEditingId(lp.id)}
                  className={ICON_BUTTON}
                >
                  <Pencil size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span className="sr-only">Edit {lp.name}</span>
                </button>
                <button
                  type="button"
                  disabled={pending != null}
                  onClick={() => setConfirmDelete(lp)}
                  className={ICON_BUTTON}
                >
                  <Trash2 size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span className="sr-only">Remove {lp.name}</span>
                </button>
              </span>
            </div>
          ),
        )}

        {roster.length === 0 && staged.length === 0 ? (
          <p className="border-b border-black/15 border-dashed px-3 py-3 text-black/45 text-xs">
            No LPs on the roster yet. Add the first below.
          </p>
        ) : null}

        {/* Staged rows: local only until "Add N LPs" writes them */}
        {staged.map((row) => (
          <div
            key={row.localId}
            className={`${GRID} border-b border-dashed border-black/15 bg-black/[0.02]`}
          >
            <span className="truncate px-3 py-1.5 font-medium text-black text-xs">{row.name}</span>
            <span className="truncate px-3 py-1.5 text-black/60 text-xs">
              {KIND_LABELS[row.kind]}
            </span>
            <span
              className="px-3 py-1.5 text-right text-black text-xs tabular-nums"
              style={monoFont}
            >
              {fmtUsd(row.committedUsd)}
            </span>
            <span
              className="px-3 py-1.5 text-right text-[10px] text-black/35 uppercase tracking-[0.15em]"
              style={monoFont}
            >
              staged
            </span>
            <span className="flex items-center justify-end px-2 py-1">
              <button
                type="button"
                disabled={pending != null}
                onClick={() => setStaged((s) => s.filter((r) => r.localId !== row.localId))}
                className={ICON_BUTTON}
              >
                <X size={13} strokeWidth={1.5} aria-hidden="true" />
                <span className="sr-only">Remove staged row {row.name}</span>
              </button>
            </span>
          </div>
        ))}

        {/* Entry grid: Enter in the Commitment cell stages the row */}
        <div className={GRID}>
          <div className="px-3 py-2">
            <input
              ref={entryNameRef}
              aria-label="New LP name"
              placeholder="LP name"
              value={entryName}
              onChange={(e) => setEntryName(e.target.value)}
              className={INPUT}
            />
          </div>
          <div className="px-3 py-2">
            <KindSelect value={entryKind} onChange={setEntryKind} ariaLabel="New LP kind" />
          </div>
          <div className="px-3 py-2">
            <input
              aria-label="New LP commitment"
              placeholder="6,000,000"
              inputMode="decimal"
              value={entryCommitment}
              onChange={(e) => setEntryCommitment(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  stageEntry();
                }
              }}
              className={`${INPUT} text-right tabular-nums`}
              style={monoFont}
            />
          </div>
          <span className="px-3 py-2 text-right text-[10px] text-black/35" style={monoFont}>
            Enter stages the row
          </span>
          <span className="flex items-center justify-end px-2 py-1">
            <button
              type="button"
              disabled={!entryReady}
              onClick={stageEntry}
              className={ICON_BUTTON}
            >
              <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
              <span className="sr-only">Stage this LP</span>
            </button>
          </span>
        </div>

        {/* Footer readback, always live */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-black/25 border-t border-dashed px-3 py-2.5">
          <p className="text-[11px] text-black/60 tabular-nums" style={monoFont}>
            {totalCount} {totalCount === 1 ? "LP" : "LPs"}. {fmtUsd(totalCommitted)} committed.
            {staged.length > 0 ? (
              <span className="text-black/40"> + {staged.length} staged</span>
            ) : null}
          </p>
          {staged.length > 0 ? (
            <button
              type="button"
              disabled={pending != null}
              onClick={addStaged}
              className="inline-flex h-8 items-center rounded-md bg-black px-3 font-medium text-white text-xs transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {pending === "add"
                ? "Adding"
                : staged.length === 1
                  ? "Add 1 LP"
                  : `Add ${staged.length} LPs`}
            </button>
          ) : null}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete != null}
        onClose={() => setConfirmDelete(null)}
        onConfirm={removeLp}
        title={confirmDelete ? `Remove ${confirmDelete.name}` : "Remove this LP"}
        body="This removes the LP and every cash flow on its account."
        confirmLabel="Remove the LP"
        pending={pending === "delete"}
        danger
      />
    </div>
  );
}
