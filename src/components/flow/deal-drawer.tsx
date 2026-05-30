"use client";

import { X } from "lucide-react";
import { Drawer } from "vaul";
import { useIsMobile } from "@/hooks/use-mobile";
import { monoFont } from "@/lib/brand-styles";
import { type Deal, formatDate, formatPct, formatUsd, sourceLabel } from "@/lib/mock/deals";
import { ScoreMeter } from "./score-meter";

export type DealAction = "diligence" | "pass" | "intro";

interface DealDrawerProps {
  deal: Deal | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAction: (deal: Deal, action: DealAction) => void;
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 border-black/15 border-b px-5 py-3 [&:nth-child(odd)]:border-r">
      <span className="text-[10px] uppercase tracking-[0.2em] text-black/45" style={monoFont}>
        {label}
      </span>
      <span className="text-sm text-black tabular-nums" style={monoFont}>
        {value}
      </span>
    </div>
  );
}

export function DealDrawer({ deal, open, onOpenChange, onAction }: DealDrawerProps) {
  const isMobile = useIsMobile();

  // Bottom sheet on phones, right-side panel on tablet/desktop.
  const contentClass = isMobile
    ? "fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col border-t border-dashed border-black/25 bg-background outline-none"
    : "fixed top-0 right-0 bottom-0 z-50 flex w-[440px] max-w-[92vw] flex-col border-l border-dashed border-black/25 bg-background outline-none";

  return (
    <Drawer.Root direction={isMobile ? "bottom" : "right"} open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Drawer.Content className={contentClass}>
          {deal ? (
            <>
              {isMobile ? (
                <Drawer.Handle className="mt-3 mb-1 h-1 w-10 shrink-0 rounded-full bg-black/15" />
              ) : null}

              <div className="shrink-0 border-b border-dashed border-black/25 px-5 py-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Drawer.Title className="text-xl font-medium tracking-tight text-black">
                      {deal.company}
                    </Drawer.Title>
                    <p
                      className="mt-1 text-[10px] uppercase tracking-[0.25em] text-black/45 tabular-nums"
                      style={monoFont}
                    >
                      {deal.id} · {deal.stage} · {formatDate(deal.dateReceived)}
                    </p>
                  </div>
                  <Drawer.Close
                    aria-label="Close deal detail"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-black/50 transition-colors hover:bg-black/5 hover:text-black active:scale-[0.97]"
                  >
                    <X size={16} strokeWidth={1.5} />
                  </Drawer.Close>
                </div>
                <Drawer.Description className="mt-3 text-sm leading-snug text-black/70">
                  {deal.oneLiner}
                </Drawer.Description>
              </div>

              <div className="flex-1 overflow-y-auto">
                <div className="border-b border-dashed border-black/25 px-5 py-5">
                  <ScoreMeter score={deal.thesisFitScore} verdict={deal.fitVerdict} />
                </div>

                <dl className="grid grid-cols-2 border-b border-dashed border-black/25">
                  <Metric label="Round" value={formatUsd(deal.roundSizeUsd)} />
                  <Metric label="Valuation" value={formatUsd(deal.valuationUsd)} />
                  <Metric label="Ask" value={formatUsd(deal.askUsd)} />
                  <Metric label="Ownership" value={formatPct(deal.ownershipPct)} />
                  <Metric label="Source" value={sourceLabel(deal.source)} />
                  <Metric label="Location" value={deal.location} />
                </dl>

                <div className="border-b border-dashed border-black/25 px-5 py-5">
                  <p
                    className="mb-3 text-[10px] uppercase tracking-[0.25em] text-black/45"
                    style={monoFont}
                  >
                    Founders
                  </p>
                  <ul className="flex flex-col gap-3">
                    {deal.founders.map((founder) => (
                      <li key={founder.name} className="flex items-baseline justify-between gap-3">
                        <div>
                          <span className="text-sm font-medium text-black">{founder.name}</span>
                          <span className="block text-xs text-black/55">{founder.role}</span>
                        </div>
                        {founder.priorCompany ? (
                          <span
                            className="shrink-0 text-[10px] uppercase tracking-[0.15em] text-black/45"
                            style={monoFont}
                          >
                            {founder.priorCompany}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="px-5 py-5">
                  <p
                    className="mb-2 text-[10px] uppercase tracking-[0.25em] text-black/45"
                    style={monoFont}
                  >
                    AI memo · draft
                  </p>
                  <p className="text-sm leading-snug text-black/70">{deal.memoSnippet}</p>
                </div>
              </div>

              <div className="mt-auto flex shrink-0 flex-col gap-2 border-t border-dashed border-black/25 px-5 py-4 sm:flex-row">
                <button
                  type="button"
                  onClick={() => onAction(deal, "diligence")}
                  className="inline-flex h-11 w-full items-center justify-center rounded-md bg-black px-4 text-sm font-medium text-white transition-colors hover:bg-black/85 active:scale-[0.98] sm:flex-1"
                >
                  Move to diligence
                </button>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onAction(deal, "intro")}
                    className="inline-flex h-11 flex-1 items-center justify-center rounded-md border border-black/25 bg-transparent px-4 text-sm font-medium text-black transition-colors hover:bg-black/5 active:scale-[0.98] sm:flex-none"
                  >
                    Request intro
                  </button>
                  <button
                    type="button"
                    onClick={() => onAction(deal, "pass")}
                    className="inline-flex h-11 flex-1 items-center justify-center rounded-md border border-black/25 bg-transparent px-4 text-sm font-medium text-black transition-colors hover:bg-black/5 active:scale-[0.98] sm:flex-none"
                  >
                    Pass
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
