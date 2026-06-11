"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { formatReceived } from "@/components/flow/inbound-format";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { monoFont } from "@/lib/brand-styles";
import type { ObservationView, UpdateView } from "@/lib/pulse/queries";
import {
  type ConfirmEdits,
  confirmObservation,
  confirmUpdateObservations,
  rejectObservation,
} from "@/lib/pulse/review-actions";

// Queue-level keyboard shortcuts reach the focused card through this event
// (the queue owns focus; the card owns its actions). Detail carries the
// update id so only one card answers.
export const REVIEW_SHORTCUT_EVENT = "pulse-review-shortcut";
export type ReviewShortcutAction = "confirm" | "edit" | "skip" | "bulk";
export interface ReviewShortcutDetail {
  updateId: string;
  action: ReviewShortcutAction;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2026-05-31" -> "May 2026" (the period chip style).
function formatPeriod(iso: string | null): string | null {
  if (!iso) return null;
  const [y, m] = iso.slice(0, 10).split("-");
  const month = Number(m);
  if (!y || !month) return null;
  return `${MONTHS[month - 1]} ${y}`;
}

// Display formatting per unit, always tabular-nums mono at the call site.
function formatValue(value: number, unit: ObservationView["unit"]): string {
  switch (unit) {
    case "usd":
      return `${value < 0 ? "-$" : "$"}${Math.abs(value).toLocaleString("en-US", {
        maximumFractionDigits: 0,
      })}`;
    case "pct":
      return `${value.toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
    case "months":
      return `${value.toLocaleString("en-US", { maximumFractionDigits: 1 })} months`;
    default:
      return value.toLocaleString("en-US");
  }
}

const UNIT_OPTIONS = [
  { value: "usd", label: "$" },
  { value: "pct", label: "%" },
  { value: "count", label: "#" },
  { value: "months", label: "months" },
];

const GRAIN_OPTIONS = [
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "annual", label: "Annual" },
  { value: "", label: "None" },
];

// A figure can go straight to the ledger only when the extraction left
// nothing to fill in. Otherwise Edit is the path.
const directlyConfirmable = (o: ObservationView) =>
  o.value != null && o.unit != null && (o.asOf ?? o.periodEnd) != null;

function PeriodChip({ obs }: { obs: ObservationView }) {
  const date = formatPeriod(obs.asOf ?? obs.periodEnd);
  const chip =
    obs.periodStatus === "explicit" && date
      ? { label: date, dashed: false }
      : obs.periodStatus === "inferred" && date
        ? { label: `as of ${date}?`, dashed: true }
        : { label: "period?", dashed: true };
  return (
    <span
      className={`inline-flex h-4 shrink-0 items-center rounded-full border border-black/30 px-1.5 text-[9px] uppercase tracking-[0.15em] text-black/55 ${
        chip.dashed ? "border-dashed" : ""
      }`}
      style={monoFont}
    >
      {chip.label}
    </span>
  );
}

interface ObservationRowProps {
  obs: ObservationView;
  editOpen: boolean;
  busy: boolean;
  busyConfirm: boolean;
  busySkip: boolean;
  onToggleEdit: () => void;
  onConfirm: (obs: ObservationView, edits?: ConfirmEdits) => void;
  onSkip: (obs: ObservationView) => void;
}

// One extracted figure: label, value, period chip, the reason it needs you,
// the evidence quote, and the Confirm / Edit / Skip actions. Edit expands
// inline with the grid-rows reveal (no overlay, no JS measurement).
function ObservationRow({
  obs,
  editOpen,
  busy,
  busyConfirm,
  busySkip,
  onToggleEdit,
  onConfirm,
  onSkip,
}: ObservationRowProps) {
  const [value, setValue] = useState(obs.value == null ? "" : String(obs.value));
  const [unit, setUnit] = useState<string>(obs.unit ?? "usd");
  const [date, setDate] = useState((obs.asOf ?? obs.periodEnd ?? "").slice(0, 10));
  const [grain, setGrain] = useState<string>(obs.grain ?? "");

  const numOk = value.trim() !== "" && Number.isFinite(Number(value));

  function save() {
    if (!numOk || !date) return;
    onConfirm(obs, {
      value: Number(value),
      unit: unit as ConfirmEdits["unit"],
      asOf: date,
      grain: (grain || null) as ConfirmEdits["grain"],
    });
  }

  return (
    <div className="border-b border-dashed border-black/15 px-4 py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <span
          className="w-28 shrink-0 text-[10px] uppercase tracking-[0.2em] text-black/45"
          style={monoFont}
        >
          {obs.metricLabel}
        </span>
        {obs.value != null ? (
          <span className="text-sm font-medium text-black tabular-nums" style={monoFont}>
            {formatValue(obs.value, obs.unit)}
          </span>
        ) : (
          <span className="text-sm text-black/40">not readable</span>
        )}
        <PeriodChip obs={obs} />
        {obs.reviewReason ? (
          <span className="text-[10px] leading-snug text-black/45">{obs.reviewReason}</span>
        ) : null}
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!directlyConfirmable(obs) || busy}
            title={directlyConfirmable(obs) ? undefined : "Edit fills in what the update left out."}
            onClick={() => onConfirm(obs)}
            className="inline-flex h-7 items-center rounded-md bg-black px-2.5 text-xs font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busyConfirm ? "Confirming" : "Confirm"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onToggleEdit}
            className="inline-flex h-7 items-center rounded-md px-2 text-xs font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
          >
            Edit
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onSkip(obs)}
            className="inline-flex h-7 items-center rounded-md px-2 text-xs font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
          >
            {busySkip ? "Skipping" : "Skip"}
          </button>
        </div>
      </div>

      {obs.evidence ? (
        <blockquote className="mt-2 border-black/15 border-l-2 pl-2.5 text-xs leading-snug text-black/55">
          “{obs.evidence}”
        </blockquote>
      ) : null}

      <div
        className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
          editOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="overflow-hidden" inert={!editOpen}>
          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-dashed border-black/15 pt-3 sm:grid-cols-4">
            <TextField
              label="Value"
              type="number"
              step="any"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <SelectField
              label="Unit"
              options={UNIT_OPTIONS}
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
            />
            <TextField
              label="As of"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <SelectField
              label="Grain"
              options={GRAIN_OPTIONS}
              value={grain}
              onChange={(e) => setGrain(e.target.value)}
            />
          </div>
          <div className="mt-3 flex items-center justify-end gap-1.5 pb-0.5">
            <button
              type="button"
              disabled={busy}
              onClick={onToggleEdit}
              className="inline-flex h-8 items-center rounded-md px-2.5 text-xs font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!numOk || !date || busy}
              onClick={save}
              className="inline-flex h-8 items-center rounded-md bg-black px-3 text-xs font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busyConfirm ? "Saving" : "Save"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// One founder update awaiting review: header with sender + subject, a row per
// extracted figure, and a one-click footer when every figure reads clean.
export function ReviewCard({
  update,
  defaultFocused,
}: {
  update: UpdateView;
  defaultFocused?: boolean;
}) {
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement>(null);
  const [editOpen, setEditOpen] = useState<Record<string, boolean>>({});
  // "<obsId>:confirm" | "<obsId>:skip" | "bulk" | null. One action at a time.
  const [pending, setPending] = useState<string | null>(null);

  const observations = update.pendingObservations;
  const bulkEligible =
    observations.length > 0 &&
    observations.every(
      (o) => o.value != null && (o.asOf ?? o.periodEnd) != null && o.keySource === "dictionary",
    );

  useEffect(() => {
    if (defaultFocused) rootRef.current?.scrollIntoView({ block: "nearest" });
  }, [defaultFocused]);

  function toggleEdit(id: string) {
    setEditOpen((s) => ({ ...s, [id]: !s[id] }));
  }

  async function confirmObs(obs: ObservationView, edits?: ConfirmEdits) {
    if (pending) return;
    if (!edits && !directlyConfirmable(obs)) {
      toast.error("Set the value and period first. Edit fills the gaps.");
      return;
    }
    setPending(`${obs.id}:confirm`);
    try {
      const result = await confirmObservation(obs.id, edits ?? {});
      if (result.ok) {
        toast("Confirmed into the ledger.");
        setEditOpen((s) => ({ ...s, [obs.id]: false }));
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(null);
    }
  }

  async function skipObs(obs: ObservationView) {
    if (pending) return;
    setPending(`${obs.id}:skip`);
    try {
      const result = await rejectObservation(obs.id);
      if (result.ok) {
        toast("Skipped. It will not enter the ledger.");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(null);
    }
  }

  async function confirmAll() {
    if (pending || !bulkEligible) return;
    setPending("bulk");
    try {
      const result = await confirmUpdateObservations(update.id);
      if (result.ok) {
        const { confirmed, remaining } = result.data;
        toast(
          remaining > 0
            ? `${confirmed} confirmed into the ledger. ${remaining} left for your eye.`
            : `${confirmed} confirmed into the ledger.`,
        );
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(null);
    }
  }

  // The queue's keyboard shortcuts land here. First pending observation only.
  // Re-subscribed every render so the handlers never go stale.
  useEffect(() => {
    function onShortcut(event: Event) {
      const detail = (event as CustomEvent<ReviewShortcutDetail>).detail;
      if (!detail || detail.updateId !== update.id) return;
      if (detail.action === "bulk") {
        confirmAll();
        return;
      }
      const first = observations[0];
      if (!first) return;
      if (detail.action === "confirm") confirmObs(first);
      if (detail.action === "edit") toggleEdit(first.id);
      if (detail.action === "skip") skipObs(first);
    }
    document.addEventListener(REVIEW_SHORTCUT_EVENT, onShortcut);
    return () => document.removeEventListener(REVIEW_SHORTCUT_EVENT, onShortcut);
  });

  const sender =
    update.senderName && update.senderEmail
      ? `${update.senderName} · ${update.senderEmail}`
      : (update.senderName ?? update.senderEmail ?? "Added by hand");

  return (
    <div
      ref={rootRef}
      className={`border border-dashed border-black/25 bg-background ${
        defaultFocused ? "ring-1 ring-black/30" : bulkEligible ? "ring-1 ring-black/20" : ""
      }`}
    >
      {/* Header: sender, subject, company, received */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-dashed border-black/15 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="truncate text-sm font-medium text-black">
              {update.subject?.trim() || "Untitled update"}
            </p>
            {update.companyName ? (
              <span
                className="inline-flex h-4 shrink-0 items-center rounded-full border border-black/30 px-1.5 text-[9px] uppercase tracking-[0.15em] text-black/55"
                style={monoFont}
              >
                {update.companyName}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-[10px] text-black/45" style={monoFont}>
            {sender}
          </p>
        </div>
        <span className="shrink-0 text-[10px] text-black/45 tabular-nums" style={monoFont}>
          {formatReceived(update.createdAt)}
        </span>
      </div>

      {/* Figures */}
      {observations.length > 0 ? (
        observations.map((obs) => (
          <ObservationRow
            key={obs.id}
            obs={obs}
            editOpen={!!editOpen[obs.id]}
            busy={pending != null}
            busyConfirm={pending === `${obs.id}:confirm`}
            busySkip={pending === `${obs.id}:skip`}
            onToggleEdit={() => toggleEdit(obs.id)}
            onConfirm={confirmObs}
            onSkip={skipObs}
          />
        ))
      ) : (
        <p className="px-4 py-3 text-xs text-black/45">
          Every figure from this update has been reviewed.
        </p>
      )}

      {/* One-click footer: only when nothing needs a correction */}
      {bulkEligible ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-black/15 px-4 py-3">
          <span className="text-[10px] text-black/45" style={monoFont}>
            Every figure reads clean. One click files them all.
          </span>
          <button
            type="button"
            disabled={pending != null}
            onClick={confirmAll}
            className="inline-flex h-8 items-center rounded-md bg-black px-3 text-xs font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {pending === "bulk"
              ? "Confirming"
              : observations.length === 1
                ? "Confirm this metric"
                : `Confirm these ${observations.length} metrics`}
          </button>
        </div>
      ) : null}
    </div>
  );
}
