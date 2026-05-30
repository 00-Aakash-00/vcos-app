"use client";

import { monoFont } from "@/lib/brand-styles";
import { type Deal, formatDate, formatUsd, sourceLabel } from "@/lib/mock/deals";
import { StatusPill } from "./status-pill";

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex flex-col gap-0.5">
      <span className="text-[10px] uppercase tracking-[0.2em] text-black/45" style={monoFont}>
        {label}
      </span>
      <span className="text-sm text-black tabular-nums" style={monoFont}>
        {value}
      </span>
    </span>
  );
}

interface DealsCardsProps {
  deals: Deal[];
  selectedId: string | null;
  onSelect: (deal: Deal) => void;
}

// Touch-friendly stacked card list shown in place of the table on small screens.
export function DealsCards({ deals, selectedId, onSelect }: DealsCardsProps) {
  if (deals.length === 0) {
    return (
      <div className="border border-dashed border-black/25 px-4 py-10 text-center">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          No deals in this view
        </span>
      </div>
    );
  }

  return (
    <div className="border border-dashed border-black/25 bg-background">
      {deals.map((deal) => {
        const selected = deal.id === selectedId;
        return (
          <button
            key={deal.id}
            type="button"
            onClick={() => onSelect(deal)}
            aria-label={`Open ${deal.company} deal`}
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
                <span className="block font-medium text-black">{deal.company}</span>
                <span className="block text-[11px] text-black/45">
                  {deal.sector} · {deal.stage}
                </span>
              </div>
              <StatusPill status={deal.status} />
            </div>

            <p className="mt-2 line-clamp-2 text-sm leading-snug text-black/70">{deal.oneLiner}</p>

            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
              <Metric label="Round" value={formatUsd(deal.roundSizeUsd)} />
              <Metric label="Valuation" value={formatUsd(deal.valuationUsd)} />
              <Metric label="Ask" value={formatUsd(deal.askUsd)} />
              <Metric label="Score" value={String(deal.thesisFitScore)} />
            </div>

            <div className="mt-3 flex items-center justify-between gap-3">
              <span
                className="truncate text-[10px] uppercase tracking-[0.2em] text-black/45"
                style={monoFont}
              >
                {sourceLabel(deal.source)}
              </span>
              <span
                className="shrink-0 text-[10px] uppercase tracking-[0.2em] text-black/45 tabular-nums"
                style={monoFont}
              >
                {formatDate(deal.dateReceived)}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
