"use client";

import { ChevronRight } from "lucide-react";
import type { KeyboardEvent } from "react";
import { monoFont } from "@/lib/brand-styles";
import type { InboundDeal } from "@/lib/inbound/deals";
import { DASH, fitCell, formatReceived } from "./inbound-format";
import { InboundStatusPill } from "./inbound-status-pill";

const HEADERS = [
  { label: "Company", align: "left" },
  { label: "One-liner", align: "left" },
  { label: "Industry", align: "left" },
  { label: "Stage", align: "left" },
  { label: "From", align: "left" },
  { label: "Fit", align: "right" },
  { label: "Received", align: "right" },
  { label: "Status", align: "left" },
] as const;

// Muted placeholder for any field the extractor abstained on.
function dash() {
  return <span className="text-black/30">{DASH}</span>;
}

// The Fit cell, all plain ink (the orange lives only in the drawer's meter).
// Conflict-capped scores carry a superscript marker; stale numbers render dimmed.
export function FitCellContent({ deal }: { deal: InboundDeal }) {
  const state = fitCell(deal.fit);
  switch (state.kind) {
    case "score":
      return (
        // A floor score renders muted so a hard outside-the-thesis 0 reads
        // differently from a mid-pack numeral at a glance.
        <span
          title={state.title}
          className={`tabular-nums ${state.score === 0 ? "text-black/45" : "text-black"}`}
        >
          {state.score}
          {state.conflict ? (
            <sup aria-hidden="true" className="ml-0.5 text-black/60">
              ×
            </sup>
          ) : null}
        </span>
      );
    case "stale":
      return (
        <span title={state.title} className="text-black/35 tabular-nums">
          {state.score ?? DASH}
        </span>
      );
    case "label":
      return (
        <span title={state.title} className="whitespace-nowrap text-[11px] text-black/40">
          {state.label}
        </span>
      );
    default:
      return dash();
  }
}

interface InboundTableProps {
  deals: InboundDeal[];
  selectedId: string | null;
  onSelect: (deal: InboundDeal) => void;
}

export function InboundTable({ deals, selectedId, onSelect }: InboundTableProps) {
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
                  No pitches in this view
                </span>
              </td>
            </tr>
          ) : (
            deals.map((deal) => {
              const selected = deal.id === selectedId;
              const oneLiner = deal.elevatorPitch ?? deal.description;
              const from = deal.fromName ?? deal.fromEmail;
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
                  aria-label={`Open ${deal.company ?? "untitled"} pitch`}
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
                      {deal.company ?? <span className="text-black/40">Untitled pitch</span>}
                    </span>
                  </td>
                  <td className="max-w-[28ch] px-3 py-3 align-middle text-black/70">
                    {oneLiner ? <span className="line-clamp-1">{oneLiner}</span> : dash()}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 align-middle text-black/70">
                    {deal.industry ?? dash()}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 align-middle text-black/70">
                    {deal.stage ?? dash()}
                  </td>
                  <td className="max-w-[20ch] px-3 py-3 align-middle text-black/60">
                    {from ? <span className="block truncate">{from}</span> : dash()}
                  </td>
                  <td className="px-3 py-3 text-right align-middle" style={monoFont}>
                    <FitCellContent deal={deal} />
                  </td>
                  <td
                    className="whitespace-nowrap px-3 py-3 text-right align-middle text-black/60 tabular-nums"
                    style={monoFont}
                  >
                    {formatReceived(deal.receivedAt)}
                  </td>
                  <td className="relative py-3 pr-9 pl-3 align-middle">
                    <InboundStatusPill status={deal.status} />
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
