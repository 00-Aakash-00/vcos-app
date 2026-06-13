"use client";

// The marks ledger for one quarter. The discipline is the product: VCOS shows
// what is on file (the prior mark, the facts) and records what the partner
// decides. It never proposes a number. Each active position either holds at the
// prior mark (carried forward) or takes a typed value with an optional why; both
// are partner-entered writes. exited / written_off positions need no mark.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import { enterMark } from "@/lib/quarter/actions";
import type { PositionRow } from "@/lib/quarter/queries";

const fmtUsd = (v: number) =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// "2026-03-31" -> "Q1 2026" for the prior-mark fact line.
function quarterOf(periodEnd: string): string {
  const [y, m] = periodEnd.split("-").map(Number);
  return `Q${Math.ceil(m / 3)} ${y}`;
}

// "6,000,000", "$6,000,000", "6000000" all read as 6000000.
function parseAmount(raw: string): number {
  const cleaned = raw.replace(/[$,\s]/g, "");
  return cleaned === "" ? Number.NaN : Number(cleaned);
}

// The standing facts for a row: invested, cost basis, realized. These are on
// file, not suggestions. No deltas, no arrows, no multiples.
function FactsRail({ position }: { position: PositionRow }) {
  const chips: { label: string; value: string }[] = [
    { label: "invested", value: fmtUsd(position.totalInvested) },
    { label: "cost basis", value: fmtUsd(position.costBasis) },
    { label: "realized", value: fmtUsd(position.realized) },
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {chips.map((chip) => (
        <span
          key={chip.label}
          className="inline-flex items-center gap-1.5 border border-dashed border-black/25 px-2 py-1 text-[10px] text-black/55 tabular-nums"
          style={monoFont}
        >
          <span className="uppercase tracking-[0.15em] text-black/35">{chip.label}</span>
          {chip.value}
        </span>
      ))}
    </div>
  );
}

function MarkRow({ position, periodEnd }: { position: PositionRow; periodEnd: string }) {
  const router = useRouter();
  const [pending, setPending] = useState<"hold" | "change" | null>(null);
  const [changing, setChanging] = useState(false);
  const [value, setValue] = useState(
    position.priorMark ? position.priorMark.valueUsd.toFixed(2) : "",
  );
  const [note, setNote] = useState("");

  const live = position.liveMark;
  const prior = position.priorMark;
  const amount = parseAmount(value);
  const changeReady = Number.isFinite(amount) && amount >= 0;

  async function write(input: { valueUsd: number; carriedForward: boolean; note?: string | null }) {
    if (pending) return;
    setPending(input.carriedForward ? "hold" : "change");
    try {
      const result = await enterMark(position.id, {
        periodEnd,
        valueUsd: input.valueUsd,
        carriedForward: input.carriedForward,
        note: input.note ?? null,
      });
      if (result.ok) {
        toast("Mark recorded.");
        setChanging(false);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-2.5 border-b border-dashed border-black/15 px-4 py-4 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-sm font-medium text-black">{position.name}</span>
          <span className="text-[11px] text-black/45 tabular-nums" style={monoFont}>
            {prior
              ? `${fmtUsd(prior.valueUsd)} held ${quarterOf(prior.periodEnd)}`
              : "no prior mark"}
          </span>
        </div>

        {/* This quarter: held, the unconfirmed pre-fill, or the entry prompt. */}
        {live ? (
          <span className="text-sm text-black tabular-nums" style={monoFont}>
            {fmtUsd(live.valueUsd)}
            <span className="ml-2 text-[10px] uppercase tracking-[0.15em] text-black/40">
              {live.carriedForward ? "held" : "marked"}
            </span>
          </span>
        ) : prior ? (
          <span
            className="text-sm text-black/40 tabular-nums underline decoration-dashed decoration-black/30 underline-offset-4"
            style={monoFont}
            title="Pre-filled from the prior mark. Nothing is recorded until you decide."
          >
            {fmtUsd(prior.valueUsd)}
          </span>
        ) : (
          <span className="text-[11px] text-black/40" style={monoFont}>
            awaiting your mark
          </span>
        )}
      </div>

      <FactsRail position={position} />

      {/* Decision row: only while this quarter has no recorded mark. */}
      {!live ? (
        <div className="flex flex-col gap-2.5">
          {!changing ? (
            <div className="flex flex-wrap items-center gap-2">
              {prior ? (
                <button
                  type="button"
                  disabled={pending != null}
                  onClick={() => write({ valueUsd: prior.valueUsd, carriedForward: true })}
                  className="inline-flex h-8 items-center rounded-md bg-black px-3 text-xs font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {pending === "hold" ? "Holding" : `Hold at ${fmtUsd(prior.valueUsd)}`}
                </button>
              ) : null}
              <button
                type="button"
                disabled={pending != null}
                onClick={() => setChanging(true)}
                className="inline-flex h-8 items-center rounded-md border border-black/25 bg-transparent px-3 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {prior ? "Change" : "Enter the mark"}
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 border-t border-dashed border-black/15 pt-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <label
                    htmlFor={`mark-${position.id}`}
                    className="text-[10px] uppercase tracking-[0.25em] text-black/45"
                    style={monoFont}
                  >
                    Value this quarter
                  </label>
                  <input
                    id={`mark-${position.id}`}
                    inputMode="decimal"
                    placeholder="Enter a dollar value"
                    value={value}
                    disabled={pending != null}
                    onChange={(e) => setValue(e.target.value)}
                    className="h-11 w-full border border-dashed border-black/25 bg-transparent px-3 text-sm text-black tabular-nums outline-none transition-colors placeholder:text-black/35 focus:border-black/40 disabled:opacity-50"
                    style={monoFont}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label
                    htmlFor={`mark-note-${position.id}`}
                    className="text-[10px] uppercase tracking-[0.25em] text-black/45"
                    style={monoFont}
                  >
                    Why (optional)
                  </label>
                  <input
                    id={`mark-note-${position.id}`}
                    placeholder="New round, secondary, write-down."
                    value={note}
                    disabled={pending != null}
                    onChange={(e) => setNote(e.target.value)}
                    className="h-11 w-full border border-dashed border-black/25 bg-transparent px-3 text-sm text-black outline-none transition-colors placeholder:text-black/35 focus:border-black/40 disabled:opacity-50"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  disabled={pending != null}
                  onClick={() => {
                    setChanging(false);
                    setValue(prior ? prior.valueUsd.toFixed(2) : "");
                    setNote("");
                  }}
                  className="inline-flex h-8 items-center rounded-md px-2.5 text-xs font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!changeReady || pending != null}
                  onClick={() => write({ valueUsd: amount, carriedForward: false, note })}
                  className="inline-flex h-8 items-center rounded-md bg-black px-3 text-xs font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {pending === "change" ? "Recording" : "Record this mark"}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </p>
  );
}

export function MarksTable({
  qcFundId: _qcFundId,
  periodEnd,
  positions,
}: {
  qcFundId: string;
  periodEnd: string;
  positions: PositionRow[];
}) {
  const active = positions.filter((p) => p.status === "active");
  const retired = positions.filter((p) => p.status !== "active");
  const confirmed = active.filter((p) => p.liveMark != null).length;

  return (
    <div className="flex flex-col gap-6">
      {/* Section intro: stated once. */}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-dashed border-black/25 pb-5">
        <div className="max-w-xl">
          <SectionLabel>Facts on file, not suggestions</SectionLabel>
          <p className="mt-2 text-sm leading-snug text-black/65">
            Marks are yours. VCOS shows what is on file and records what you decide. It never
            proposes a number.
          </p>
        </div>
        <span className="text-[11px] text-black/55 tabular-nums" style={monoFont}>
          {confirmed} / {active.length} confirmed
        </span>
      </div>

      {/* Active positions: one decision per row. */}
      <div className="border border-dashed border-black/25 bg-background">
        {active.length > 0 ? (
          active.map((p) => <MarkRow key={p.id} position={p} periodEnd={periodEnd} />)
        ) : (
          <p className="px-4 py-4 text-sm text-black/45">
            No active positions to mark this quarter.
          </p>
        )}
      </div>

      {/* Retired positions: no mark needed. */}
      {retired.length > 0 ? (
        <div>
          <SectionLabel>No mark needed</SectionLabel>
          <div className="mt-3 flex flex-wrap gap-2">
            {retired.map((p) => (
              <span
                key={p.id}
                className="inline-flex items-center gap-2 border border-dashed border-black/20 px-2.5 py-1.5 text-xs text-black/45"
              >
                {p.name}
                <span
                  className="text-[10px] uppercase tracking-[0.15em] text-black/35"
                  style={monoFont}
                >
                  {p.status === "exited" ? "exited" : "written off"}
                </span>
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
