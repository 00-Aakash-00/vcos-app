"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { monoFont } from "@/lib/brand-styles";
import type { InboundDeal, InboundStatus } from "@/lib/inbound/deals";
import { AddDealModal } from "./add-deal-modal";
import type { AssignableMember } from "./fit-panel";
import { InboundCards } from "./inbound-cards";
import { InboundDrawer } from "./inbound-drawer";
import { anyFitPending, compareByFit, INBOUND_STATUS_META } from "./inbound-format";
import { InboundTable } from "./inbound-table";

type Filter = InboundStatus | "all";
type Sort = "fit" | "newest";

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

// Slim dashed banner shown above the table until the scope has a thesis: the
// inbox cannot rank without one.
function NoThesisBanner() {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border border-dashed border-black/25 px-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          Thesis fit
        </span>
        <p className="text-sm leading-snug text-black/65">
          Deals are not ranked yet. Add your investment thesis and every pitch gets scored against
          it.
        </p>
      </div>
      <Link
        href="/settings"
        className="inline-flex h-8 shrink-0 items-center justify-center rounded-md border border-black/25 bg-transparent px-3 text-xs font-medium text-black transition-colors hover:bg-black/5"
      >
        Add your thesis
      </Link>
    </div>
  );
}

interface InboundViewProps {
  deals: InboundDeal[];
  thesisReady: boolean;
  members: AssignableMember[];
}

export function InboundView({ deals, thesisReady, members }: InboundViewProps) {
  const router = useRouter();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [addOpen, setAddOpen] = useState(false);

  // Default to the ranked inbox once scoring is in play; newest-first otherwise.
  const anyScore = deals.some((d) => d.fit && d.fit.score != null);
  const [sort, setSort] = useState<Sort>(thesisReady && anyScore ? "fit" : "newest");

  // While any visible score is still moving, refresh on a slow poll. Also
  // covers open deals with NO score row yet when a thesis exists (the sweep
  // enqueues them within a minute; without polling they would sit on "Scoring"
  // until a manual reload). Stops by itself once everything is settled.
  const pending =
    anyFitPending(deals) ||
    (thesisReady &&
      deals.some((d) => !d.fit && (d.status === "extracted" || d.status === "reviewing")));
  useEffect(() => {
    if (!pending) return;
    const id = setInterval(() => router.refresh(), 5_000);
    return () => clearInterval(id);
  }, [pending, router]);

  if (deals.length === 0) {
    return (
      <>
        <EmptyState onAddDeal={() => setAddOpen(true)} />
        <AddDealModal open={addOpen} onClose={() => setAddOpen(false)} />
      </>
    );
  }

  const selectedDeal = deals.find((deal) => deal.id === selectedId) ?? null;
  const filtered = filter === "all" ? deals : deals.filter((deal) => deal.status === filter);
  const visibleDeals = sort === "fit" ? [...filtered].sort(compareByFit) : filtered;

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

  const sorts: { key: Sort; label: string }[] = [
    { key: "fit", label: "Fit" },
    { key: "newest", label: "Newest" },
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

      {!thesisReady ? <NoThesisBanner /> : null}

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-1">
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

        {/* Sort toggle, same underline pattern as the filters. Hidden until a
            thesis exists (there is nothing to rank by). */}
        {thesisReady ? (
          <div className="flex items-center gap-1">
            <span
              className="pb-1.5 text-[10px] uppercase tracking-[0.2em] text-black/40"
              style={monoFont}
            >
              Sort
            </span>
            {sorts.map((s) => {
              const active = s.key === sort;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setSort(s.key)}
                  className={`inline-flex items-center border-b-2 px-2 pb-1.5 text-xs transition-colors active:scale-[0.98] ${
                    active
                      ? "border-black font-medium text-black"
                      : "border-transparent text-black/50 hover:text-black"
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        ) : null}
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

      <InboundDrawer
        deal={selectedDeal}
        open={open}
        onOpenChange={setOpen}
        thesisReady={thesisReady}
        members={members}
      />
      <AddDealModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}
