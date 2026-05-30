"use client";

import { ChevronRight } from "lucide-react";
import type { KeyboardEvent } from "react";
import { monoFont } from "@/lib/brand-styles";
import { type Deal, formatDate, formatPct, formatUsd, sourceLabel } from "@/lib/mock/deals";
import { StatusPill } from "./status-pill";

const HEADERS = [
  { label: "Company", align: "left" },
  { label: "Stage", align: "left" },
  { label: "Round", align: "right" },
  { label: "Valuation", align: "right" },
  { label: "Ask", align: "right" },
  { label: "Own.", align: "right" },
  { label: "Score", align: "right" },
  { label: "Source", align: "left" },
  { label: "Received", align: "right" },
  { label: "Status", align: "left" },
] as const;

interface DealsTableProps {
  deals: Deal[];
  selectedId: string | null;
  onSelect: (deal: Deal) => void;
}

export function DealsTable({ deals, selectedId, onSelect }: DealsTableProps) {
  return (
    <div className="max-h-[calc(100dvh-14rem)] overflow-auto border border-dashed border-black/25 bg-background">
      <table className="w-full border-separate border-spacing-0 text-sm [&_tbody_td]:border-black/15 [&_tbody_td]:border-b [&_tbody_td]:border-dashed [&_tbody_tr:last-child_td]:border-b-0">
        <thead>
          <tr>
            {HEADERS.map((header, i) => (
              <th
                // biome-ignore lint/suspicious/noArrayIndexKey: static header list, order is stable
                key={i}
                className={`sticky top-0 z-10 border-black/25 border-b border-dashed bg-background px-3 py-2.5 font-normal text-[10px] text-black/45 uppercase tracking-[0.2em] ${
                  header.align === "right" ? "text-right" : "text-left"
                }`}
                style={monoFont}
              >
                {header.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {deals.length === 0 ? (
            <tr>
              <td colSpan={HEADERS.length} className="px-3 py-10 text-center">
                <span
                  className="text-[10px] uppercase tracking-[0.25em] text-black/40"
                  style={monoFont}
                >
                  No deals in this view
                </span>
              </td>
            </tr>
          ) : (
            deals.map((deal) => {
              const selected = deal.id === selectedId;
              const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(deal);
                }
              };
              return (
                // biome-ignore lint/a11y/useSemanticElements: a clickable data row cannot be a <button> (it wraps table cells)
                <tr
                  key={deal.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Open ${deal.company} deal`}
                  onClick={() => onSelect(deal)}
                  onKeyDown={onKeyDown}
                  className={`group cursor-pointer outline-none transition-colors hover:bg-black/[0.03] ${
                    selected ? "bg-black/[0.05]" : ""
                  }`}
                >
                  <td className="relative px-3 py-3 align-middle">
                    {selected ? (
                      <span
                        aria-hidden="true"
                        className="absolute top-0 bottom-0 left-0 w-[2px] bg-black"
                      />
                    ) : null}
                    <span className="block whitespace-nowrap font-medium text-black">
                      {deal.company}
                    </span>
                    <span className="block text-[11px] text-black/45">{deal.sector}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 align-middle text-black/70">
                    {deal.stage}
                  </td>
                  <td
                    className="px-3 py-3 text-right align-middle text-black tabular-nums"
                    style={monoFont}
                  >
                    {formatUsd(deal.roundSizeUsd)}
                  </td>
                  <td
                    className="px-3 py-3 text-right align-middle text-black tabular-nums"
                    style={monoFont}
                  >
                    {formatUsd(deal.valuationUsd)}
                  </td>
                  <td
                    className="px-3 py-3 text-right align-middle text-black/70 tabular-nums"
                    style={monoFont}
                  >
                    {formatUsd(deal.askUsd)}
                  </td>
                  <td
                    className="px-3 py-3 text-right align-middle text-black/70 tabular-nums"
                    style={monoFont}
                  >
                    {formatPct(deal.ownershipPct)}
                  </td>
                  <td
                    className="px-3 py-3 text-right align-middle text-black tabular-nums"
                    style={monoFont}
                  >
                    {deal.thesisFitScore}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 align-middle text-black/60">
                    {sourceLabel(deal.source)}
                  </td>
                  <td
                    className="px-3 py-3 text-right align-middle text-black/60 tabular-nums"
                    style={monoFont}
                  >
                    {formatDate(deal.dateReceived)}
                  </td>
                  <td className="relative py-3 pr-9 pl-3 align-middle">
                    <StatusPill status={deal.status} />
                    <ChevronRight
                      size={16}
                      strokeWidth={1.5}
                      aria-hidden="true"
                      className="-translate-y-1/2 absolute top-1/2 right-3 text-black/40 opacity-0 transition-opacity group-hover:opacity-100"
                    />
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
