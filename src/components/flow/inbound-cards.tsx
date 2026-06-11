"use client";

import { monoFont } from "@/lib/brand-styles";
import type { InboundDeal } from "@/lib/inbound/deals";
import { fitCell, formatReceived } from "./inbound-format";
import { InboundStatusPill } from "./inbound-status-pill";

interface InboundCardsProps {
  deals: InboundDeal[];
  selectedId: string | null;
  onSelect: (deal: InboundDeal) => void;
}

// Touch-friendly stacked list shown in place of the table on narrow screens.
export function InboundCards({ deals, selectedId, onSelect }: InboundCardsProps) {
  if (deals.length === 0) {
    return (
      <div className="border border-dashed border-black/25 px-4 py-10 text-center">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          No pitches in this view
        </span>
      </div>
    );
  }

  return (
    <div className="border border-dashed border-black/25 bg-background">
      {deals.map((deal) => {
        const selected = deal.id === selectedId;
        const oneLiner = deal.elevatorPitch ?? deal.description;
        const from = deal.fromName ?? deal.fromEmail;
        const meta = [deal.industry, deal.stage].filter(Boolean).join(" · ");
        const fit = fitCell(deal.fit);
        const fitLabel =
          fit.kind === "score"
            ? `Fit ${fit.score}${fit.conflict ? "×" : ""}`
            : fit.kind === "stale"
              ? `Fit ${fit.score ?? "-"}`
              : fit.kind === "label"
                ? fit.label
                : null;
        return (
          <button
            key={deal.id}
            type="button"
            onClick={() => onSelect(deal)}
            aria-label={`Open ${deal.company ?? "untitled"} pitch`}
            className={`relative block w-full border-black/15 border-b border-dashed px-4 py-4 text-left outline-none transition-colors last:border-b-0 hover:bg-black/[0.03] active:bg-black/[0.05] ${
              selected ? "bg-black/[0.05]" : ""
            }`}
          >
            {selected ? (
              <span
                aria-hidden="true"
                className="absolute top-0 bottom-0 left-0 w-[2px] bg-black"
              />
            ) : null}

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="block font-medium text-black">
                  {deal.company ?? <span className="text-black/40">Untitled pitch</span>}
                </span>
                {meta ? <span className="block text-[11px] text-black/45">{meta}</span> : null}
              </div>
              <InboundStatusPill status={deal.status} />
            </div>

            <p className="mt-2 line-clamp-2 text-sm leading-snug text-black/70">
              {oneLiner ?? <span className="text-black/30">No one-liner extracted yet.</span>}
            </p>

            <div className="mt-3 flex items-center justify-between gap-3">
              <span
                className="truncate text-[10px] uppercase tracking-[0.2em] text-black/45"
                style={monoFont}
              >
                {from ?? "Unknown sender"}
              </span>
              <span
                className={`shrink-0 text-[10px] uppercase tracking-[0.2em] tabular-nums ${
                  fit.kind === "stale" ? "text-black/30" : "text-black/45"
                }`}
                style={monoFont}
                title={fit.kind !== "dash" ? fit.title : undefined}
              >
                {fitLabel ? `${fitLabel} · ` : ""}
                {formatReceived(deal.receivedAt)}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
