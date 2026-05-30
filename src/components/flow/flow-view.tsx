"use client";

import { useState } from "react";
import { monoFont } from "@/lib/brand-styles";
import { type Deal, type DealStatus, STATUS_META, STATUS_ORDER } from "@/lib/mock/deals";
import { notifyIntroRequested, notifyMovedToDiligence, notifyPassed } from "@/lib/toast";
import { type DealAction, DealDrawer } from "./deal-drawer";
import { DealsCards } from "./deals-cards";
import { DealsTable } from "./deals-table";

type Filter = DealStatus | "all";

const NEXT_STATUS: Record<DealAction, DealStatus> = {
  diligence: "diligence",
  pass: "passed",
  intro: "intro_requested",
};

export function FlowView({ deals: initialDeals }: { deals: Deal[] }) {
  const [deals, setDeals] = useState<Deal[]>(initialDeals);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");

  const selectedDeal = deals.find((deal) => deal.id === selectedId) ?? null;
  const visibleDeals = filter === "all" ? deals : deals.filter((deal) => deal.status === filter);

  const setStatus = (id: string, status: DealStatus) => {
    setDeals((current) => current.map((deal) => (deal.id === id ? { ...deal, status } : deal)));
  };

  const select = (deal: Deal) => {
    setSelectedId(deal.id);
    setOpen(true);
  };

  const handleAction = (deal: Deal, action: DealAction) => {
    const previousStatus = deal.status;
    setStatus(deal.id, NEXT_STATUS[action]);
    setOpen(false);
    if (action === "diligence") notifyMovedToDiligence(deal);
    else if (action === "intro") notifyIntroRequested(deal);
    else notifyPassed(deal, () => setStatus(deal.id, previousStatus));
  };

  const filters: { key: Filter; label: string; count: number }[] = [
    { key: "all", label: "All", count: deals.length },
    ...STATUS_ORDER.map((status) => ({
      key: status,
      label: STATUS_META[status].label,
      count: deals.filter((deal) => deal.status === status).length,
    })),
  ];

  return (
    <div className="px-4 py-6 md:px-6">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-2xl font-medium tracking-tight text-black">Inbound deals</h1>
        <span
          className="text-[10px] uppercase tracking-[0.25em] text-black/45 tabular-nums"
          style={monoFont}
        >
          {visibleDeals.length} shown · {deals.length} total
        </span>
      </div>

      <div className="mb-4 flex flex-wrap gap-1">
        {filters.map((tab) => {
          const active = tab.key === filter;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-2.5 pb-1.5 text-xs transition-colors active:scale-[0.98] ${
                active
                  ? "border-black font-medium text-black"
                  : "border-transparent text-black/50 hover:text-black"
              }`}
            >
              {tab.label}
              <span className="text-[10px] text-black/40 tabular-nums" style={monoFont}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Dense table on wide screens (where all columns fit), card list otherwise. */}
      <div className="hidden xl:block">
        <DealsTable deals={visibleDeals} selectedId={open ? selectedId : null} onSelect={select} />
      </div>
      <div className="xl:hidden">
        <DealsCards deals={visibleDeals} selectedId={open ? selectedId : null} onSelect={select} />
      </div>

      <DealDrawer deal={selectedDeal} open={open} onOpenChange={setOpen} onAction={handleAction} />
    </div>
  );
}
