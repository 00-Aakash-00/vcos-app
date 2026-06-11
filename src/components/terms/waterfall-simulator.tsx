"use client";

// "Who gets what": the waterfall simulator. One E2B run precomputed the full
// grid (16 toggle combos x dense exit ladder); everything here is lookup, so
// the slider scrubs with zero latency. Bars are plain divs; mono numerals;
// purple marks the investor segment (the chart's accent); transitions are
// width-only and reduced-motion safe.

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { monoFont } from "@/lib/brand-styles";
import { runSimulationAction } from "@/lib/terms/actions";
import { formatUsdCompact } from "@/lib/terms/format";
import type { TermSheetDetail } from "@/lib/terms/queries";
import type { NarrativeTemplates } from "@/lib/terms/sim/narrate";
import { type ComboResult, type SimInput, TOGGLE_BITS } from "@/lib/terms/sim/types";

interface GridData {
  combos: ComboResult[];
  inputs: SimInput;
  narratives: NarrativeTemplates;
}

function gridFromDetail(detail: TermSheetDetail): GridData | null {
  const sim = detail.simulations.find((s) => s.kind === "waterfall_grid");
  if (!sim) return null;
  const combos = (sim.outputs as { combos?: ComboResult[] }).combos;
  const inputs = sim.inputs as unknown as SimInput;
  if (!Array.isArray(combos) || !inputs?.exits?.length) return null;
  return { combos, inputs, narratives: sim.narrativeTemplates as unknown as NarrativeTemplates };
}

const PRESETS = [30_000_000, 60_000_000, 120_000_000];

function Bar({
  label,
  usd,
  pct,
  max,
  accent,
}: {
  label: string;
  usd: number;
  pct: number;
  max: number;
  accent?: boolean;
}) {
  const width = max > 0 ? Math.max((usd / max) * 100, usd > 0 ? 1.5 : 0) : 0;
  return (
    <div className="flex items-center gap-3">
      <span className="w-24 shrink-0 text-[11px] text-black/55" style={monoFont}>
        {label}
      </span>
      <div className="relative h-4 flex-1">
        <div
          className={`h-4 transition-[width] duration-200 ease-out motion-reduce:transition-none ${
            accent ? "bg-[#9c40ff]" : "bg-black"
          }`}
          style={{ width: `${width}%` }}
        />
      </div>
      <span
        className="w-28 shrink-0 text-right text-[12px] text-black tabular-nums"
        style={monoFont}
      >
        {formatUsdCompact(usd)}
        <span className="text-black/40"> · {pct.toFixed(1)}%</span>
      </span>
    </div>
  );
}

function Toggle({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex h-7 items-center gap-1.5 border px-2.5 text-[10px] uppercase tracking-[0.15em] transition-colors ${
        on
          ? "border-black bg-black text-white"
          : "border-black/25 border-dashed text-black/55 hover:border-black/45"
      }`}
      style={monoFont}
    >
      {children}
    </button>
  );
}

export function WaterfallSimulator({ detail }: { detail: TermSheetDetail }) {
  const stored = useMemo(() => gridFromDetail(detail), [detail]);
  const [grid, setGrid] = useState<GridData | null>(stored);
  const [pending, startTransition] = useTransition();

  const writtenCombo = grid
    ? (grid.inputs.participatingAsWritten ? TOGGLE_BITS.participating : 0) |
      (grid.inputs.fullRatchetAsWritten ? TOGGLE_BITS.fullRatchet : 0) |
      (grid.inputs.poolPreMoneyAsWritten ? TOGGLE_BITS.poolPreMoney : 0)
    : 0;
  const [combo, setCombo] = useState<number | null>(null);
  const activeCombo = combo ?? writtenCombo;
  const [exitIdx, setExitIdx] = useState<number | null>(null);

  const run = () =>
    startTransition(async () => {
      const res = await runSimulationAction(detail.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      if ("missing" in res.data) {
        toast.error(
          "The sheet does not state the round size and valuation, so the economics cannot be modeled yet.",
        );
        return;
      }
      setGrid({
        combos: res.data.output.combos,
        inputs: res.data.output.inputs,
        narratives: res.data.narratives,
      });
      toast.success("Economics computed.");
    });

  if (!grid) {
    return (
      <div className="flex flex-col items-start gap-3 border border-black/25 border-dashed px-6 py-8">
        <p className="max-w-prose text-black/60 text-sm">
          Model who gets what at every exit value, straight from the verified terms: preference
          against conversion, participation, the anti-dilution mechanics, the pool. Computed by a
          deterministic engine, not a language model.
        </p>
        <Button onClick={run} disabled={pending}>
          {pending ? "Computing" : "Run the numbers"}
        </Button>
      </div>
    );
  }

  const comboData = grid.combos.find((c) => c.combo === activeCombo) ?? grid.combos[0];
  const exits = grid.inputs.exits;
  const idx =
    exitIdx ??
    Math.max(
      exits.findIndex((e) => e >= 60_000_000),
      0,
    );
  const slice = comboData.slices[Math.min(idx, comboData.slices.length - 1)];
  const exitUsd = slice.exitUsd;
  const maxPayout = Math.max(slice.founders, slice.employees, slice.investor, slice.newInvestor, 1);
  const pct = (v: number) => (exitUsd > 0 ? (v / exitUsd) * 100 : 0);
  const flip = (bit: number) => setCombo(activeCombo ^ bit);
  const n = grid.narratives;

  return (
    <div className="flex flex-col gap-5">
      <div className="border border-black/25 border-dashed">
        <div className="flex items-center justify-between border-black/15 border-b px-5 py-3">
          <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
            Who gets what
          </span>
          <span className="text-[11px] text-black/40" style={monoFont}>
            deterministic engine · not a language model
          </span>
        </div>

        <div className="flex flex-col gap-4 px-5 py-4">
          <div className="flex items-center gap-4">
            <span className="text-[10px] uppercase tracking-[0.2em] text-black/45" style={monoFont}>
              Exit value
            </span>
            <span className="font-medium text-black text-lg tabular-nums" style={monoFont}>
              {formatUsdCompact(exitUsd)}
            </span>
            <div className="ml-auto flex gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    let best = 0;
                    exits.forEach((e, i) => {
                      if (Math.abs(e - p) < Math.abs(exits[best] - p)) best = i;
                    });
                    setExitIdx(best);
                  }}
                  className={`border px-2 py-0.5 text-[10px] tabular-nums transition-colors ${
                    Math.abs(exitUsd - p) < 1e3
                      ? "border-black text-black"
                      : "border-black/20 border-dashed text-black/45 hover:border-black/45"
                  }`}
                  style={monoFont}
                >
                  {formatUsdCompact(p)}
                </button>
              ))}
            </div>
          </div>

          <input
            type="range"
            min={0}
            max={exits.length - 1}
            value={idx}
            onChange={(e) => setExitIdx(Number(e.target.value))}
            aria-label="Exit value"
            className="vcos-slider w-full"
          />

          <div className="flex flex-wrap gap-2">
            <Toggle
              on={(activeCombo & TOGGLE_BITS.participating) !== 0}
              onClick={() => flip(TOGGLE_BITS.participating)}
            >
              Participating
            </Toggle>
            <Toggle
              on={(activeCombo & TOGGLE_BITS.fullRatchet) !== 0}
              onClick={() => flip(TOGGLE_BITS.fullRatchet)}
            >
              Full ratchet
            </Toggle>
            <Toggle
              on={(activeCombo & TOGGLE_BITS.downRound) !== 0}
              onClick={() => flip(TOGGLE_BITS.downRound)}
            >
              Down round next
            </Toggle>
            <Toggle
              on={(activeCombo & TOGGLE_BITS.poolPreMoney) !== 0}
              onClick={() => flip(TOGGLE_BITS.poolPreMoney)}
            >
              Pool in pre-money
            </Toggle>
            {combo !== null && combo !== writtenCombo ? (
              <button
                type="button"
                onClick={() => setCombo(null)}
                className="text-[10px] text-black/45 uppercase tracking-[0.15em] underline-offset-2 hover:underline"
                style={monoFont}
              >
                Back to as written
              </button>
            ) : (
              <span
                className="self-center text-[10px] text-black/35 uppercase tracking-[0.15em]"
                style={monoFont}
              >
                As written
              </span>
            )}
          </div>

          <div className="flex flex-col gap-2 pt-1">
            <Bar label="Founders" usd={slice.founders} pct={pct(slice.founders)} max={maxPayout} />
            <Bar
              label="Employees"
              usd={slice.employees}
              pct={pct(slice.employees)}
              max={maxPayout}
            />
            <Bar
              label="Investor"
              usd={slice.investor}
              pct={pct(slice.investor)}
              max={maxPayout}
              accent
            />
            {slice.newInvestor > 0 ? (
              <Bar
                label="New round"
                usd={slice.newInvestor}
                pct={pct(slice.newInvestor)}
                max={maxPayout}
              />
            ) : null}
          </div>

          {comboData.crossoverUsd ? (
            <p className="text-[12px] text-black/55 leading-snug">
              The preference stops mattering above a {formatUsdCompact(comboData.crossoverUsd)} exit
              under these toggles.
            </p>
          ) : null}
        </div>
      </div>

      {n.crossover || n.participationDelta || n.ratchetDelta ? (
        <div className="flex flex-col gap-1.5 border border-black/25 border-dashed px-5 py-4">
          {[n.crossover, n.participationDelta, n.ratchetDelta].filter(Boolean).map((line) => (
            <p key={line as string} className="text-[13px] text-black/65 leading-snug">
              {line}
            </p>
          ))}
        </div>
      ) : null}

      <p className="text-[11px] text-black/35 leading-snug">{n.assumptions}</p>

      <div>
        <Button variant="secondary" onClick={run} disabled={pending}>
          {pending ? "Recomputing" : "Recompute"}
        </Button>
      </div>
    </div>
  );
}
