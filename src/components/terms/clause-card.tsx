"use client";

import { monoFont } from "@/lib/brand-styles";
import { clauseLabel, clauseNorm, DASH, formatClauseValue, meterFor } from "@/lib/terms/format";
import { NORMS_PROVENANCE } from "@/lib/terms/norms";
import type { TermSheetClauseRow } from "@/lib/terms/queries";
import { SeverityPill } from "./severity-pill";

// Provenance badge for the Cell status (the Flow drawer vocabulary).
function statusBadge(status: string): { label: string; className: string } | null {
  switch (status) {
    case "confirmed":
      return { label: "Confirmed", className: "border-transparent bg-black text-white" };
    case "found":
      return { label: "Found", className: "border-black/25 text-black/55" };
    case "inferred":
      return { label: "Inferred", className: "border-black/15 text-black/40" };
    default:
      return null;
  }
}

// Hairline market meter: where this sheet sits vs the Venture Deals norm tick.
// Pure divs, mono numerals; the deal marker is plain ink.
function MarketMeter({ clause }: { clause: TermSheetClauseRow }) {
  const meter = meterFor(clause.clauseKey, clause.normalized);
  if (!meter || !Number.isFinite(meter.value)) return null;
  const pct = (n: number) =>
    `${Math.min(100, Math.max(0, ((n - meter.min) / (meter.max - meter.min)) * 100))}%`;
  return (
    <div className="mt-2.5 flex items-center gap-3">
      <div className="relative h-3 flex-1">
        <div className="absolute inset-x-0 top-1/2 h-px bg-black/15" />
        {/* Norm tick */}
        <div
          className="-translate-x-1/2 absolute top-0.5 h-2 w-px bg-black/40"
          style={{ left: pct(meter.norm) }}
          title={`Market norm: ${meter.format(meter.norm)}`}
        />
        {/* This sheet */}
        <div
          className="-translate-x-1/2 -translate-y-1/2 absolute top-1/2 h-2 w-2 rounded-full bg-black"
          style={{ left: pct(meter.value) }}
          title={`This sheet: ${meter.format(meter.value)}`}
        />
      </div>
      <span className="text-[10px] text-black/45 tabular-nums" style={monoFont}>
        norm {meter.format(meter.norm)} · here {meter.format(meter.value)}
      </span>
    </div>
  );
}

// One clause: label + provenance + severity, the verified value, the market
// meter where numeric, the plain-English explanation, and evidence revealed
// inline on hover/focus (the Flow drawer grid-rows pattern; reduced-motion safe).
export function ClauseCard({ clause }: { clause: TermSheetClauseRow }) {
  const missing = clause.cell.status === "missing";
  const value = missing ? null : formatClauseValue(clause.clauseKey, clause.normalized);
  const evidence = clause.cell.evidence?.trim() || null;
  const badge = statusBadge(clause.cell.status);

  return (
    <div className="group/clause flex flex-col gap-1.5 border-black/15 border-b px-5 py-4 last:border-b-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] uppercase tracking-[0.2em] text-black/45" style={monoFont}>
          {clauseLabel(clause.clauseKey)}
        </span>
        {badge ? (
          <span
            className={`inline-flex h-4 items-center rounded-full border px-1.5 text-[9px] uppercase tracking-[0.15em] ${badge.className}`}
            style={monoFont}
          >
            {badge.label}
          </span>
        ) : null}
        {clause.needsReview && !missing ? (
          <span
            className="inline-flex h-4 items-center rounded-full border border-black/15 px-1.5 text-[9px] text-black/40 uppercase tracking-[0.15em]"
            style={monoFont}
          >
            Re-check
          </span>
        ) : null}
        <span className="flex-1" />
        <SeverityPill severity={clause.severity} walkAway={clause.walkAway} />
      </div>

      {missing ? (
        <p className="text-black/45 text-sm">
          Not addressed in this sheet.
          {clause.severity !== "ok" ? " Worth asking before signing." : ""}
        </p>
      ) : (
        <>
          {evidence ? (
            <button
              type="button"
              className="w-fit cursor-help rounded-sm text-left font-medium text-base text-black tabular-nums"
              title={`Evidence: ${evidence}`}
            >
              {value ?? DASH}
            </button>
          ) : (
            <span className="font-medium text-base text-black tabular-nums">{value ?? DASH}</span>
          )}
          <MarketMeter clause={clause} />
        </>
      )}

      {clause.explanation || clause.rationale ? (
        <p className="mt-1 max-w-prose text-[13px] text-black/65 leading-relaxed">
          {clause.explanation ?? clause.rationale}
        </p>
      ) : null}

      <p className="text-[11px] text-black/40 leading-snug">
        {clauseNorm(clause.clauseKey)}{" "}
        <span className="text-black/30" style={monoFont}>
          · {NORMS_PROVENANCE}
        </span>
      </p>

      {evidence ? (
        <div className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-200 ease-out [&:focus-within]:grid-rows-[1fr] group-hover/clause:grid-rows-[1fr] motion-reduce:transition-none">
          <div className="overflow-hidden">
            <div className="mt-1 border-black/15 border-l-2 pl-2.5">
              <span
                className="block text-[9px] uppercase tracking-[0.25em] text-black/40"
                style={monoFont}
              >
                Evidence{clause.cell.sourceRef ? ` · ${clause.cell.sourceRef}` : ""}
              </span>
              <p className="mt-0.5 text-black/55 text-xs leading-snug">"{evidence}"</p>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
