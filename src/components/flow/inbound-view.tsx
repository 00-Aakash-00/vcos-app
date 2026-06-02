"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { monoFont } from "@/lib/brand-styles";
import type { InboundDeal, InboundStatus } from "@/lib/inbound/deals";
import { AddDealModal } from "./add-deal-modal";
import { InboundCards } from "./inbound-cards";
import { InboundDrawer } from "./inbound-drawer";
import { INBOUND_STATUS_META } from "./inbound-format";
import { InboundTable } from "./inbound-table";

type Filter = InboundStatus | "all";

// The statuses that can appear in Flow (matches getInboundDeals), in display order.
const FLOW_STATUSES: InboundStatus[] = ["extracted", "reviewing", "diligence", "passed"];

// Empty state: a dashed-border panel pointing the user to their inbound address.
function EmptyState({ onAddDeal }: { onAddDeal: () => void }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6">
      <div className="flex w-full max-w-md flex-col items-center gap-5 border border-dashed border-black/25 p-6 text-center sm:p-10">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          Flow
        </span>
        <h1 className="text-2xl font-medium tracking-tight text-black">No inbound pitches yet.</h1>
        <p className="text-sm leading-snug text-black/60">
          Forward a deck or intro to your inbound address and it lands here, read and routed. Your
          address is in Settings.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={onAddDeal}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-black px-4 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98]"
          >
            <Plus size={15} strokeWidth={1.5} aria-hidden="true" />
            Add a deal
          </button>
          <Link
            href="/settings"
            className="inline-flex h-9 items-center justify-center rounded-md border border-black/25 bg-transparent px-4 text-sm font-medium text-black transition-colors hover:bg-black/5"
          >
            Find your inbound address
          </Link>
        </div>
      </div>
    </div>
  );
}

export function InboundView({ deals }: { deals: InboundDeal[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [addOpen, setAddOpen] = useState(false);

  if (deals.length === 0) {
    return (
      <>
        <EmptyState onAddDeal={() => setAddOpen(true)} />
        <AddDealModal open={addOpen} onClose={() => setAddOpen(false)} />
      </>
    );
  }

  const selectedDeal = deals.find((deal) => deal.id === selectedId) ?? null;
  const visibleDeals = filter === "all" ? deals : deals.filter((deal) => deal.status === filter);

  const select = (deal: InboundDeal) => {
    setSelectedId(deal.id);
    setOpen(true);
  };

  const filters: { key: Filter; label: string; count: number }[] = [
    { key: "all", label: "All", count: deals.length },
    ...FLOW_STATUSES.map((status) => ({
      key: status as Filter,
      label: INBOUND_STATUS_META[status].label,
      count: deals.filter((deal) => deal.status === status).length,
    })),
  ];

  return (
    <div className="px-4 py-6 md:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-2xl font-medium tracking-tight text-black">Inbound deals</h1>
          <span
            className="text-[10px] uppercase tracking-[0.25em] text-black/45 tabular-nums"
            style={monoFont}
          >
            {visibleDeals.length} shown · {deals.length} total
          </span>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-black px-4 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98]"
        >
          <Plus size={15} strokeWidth={1.5} aria-hidden="true" />
          Add deal
        </button>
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
        <InboundTable
          deals={visibleDeals}
          selectedId={open ? selectedId : null}
          onSelect={select}
        />
      </div>
      <div className="xl:hidden">
        <InboundCards
          deals={visibleDeals}
          selectedId={open ? selectedId : null}
          onSelect={select}
        />
      </div>

      <InboundDrawer deal={selectedDeal} open={open} onOpenChange={setOpen} />
      <AddDealModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}
