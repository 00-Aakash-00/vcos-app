"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { InboundCards } from "@/components/flow/inbound-cards";
import { InboundTable } from "@/components/flow/inbound-table";
import { monoFont } from "@/lib/brand-styles";
import type { InboundDeal } from "@/lib/inbound/deals";

type Tab = "diligence" | "portfolio";

// Empty state: nothing in diligence, point back to Flow.
function EmptyState() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6">
      <div className="flex w-full max-w-md flex-col items-center gap-5 border border-dashed border-black/25 p-6 text-center sm:p-10">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          Clarity
        </span>
        <h1 className="text-2xl font-medium tracking-tight text-black">
          Nothing in diligence yet.
        </h1>
        <p className="text-sm leading-snug text-black/60">
          Move a pitch from Flow to start. Its deck and files land here for review.
        </p>
        <Link
          href="/"
          className="inline-flex h-9 items-center justify-center rounded-md border border-black/25 bg-transparent px-4 text-sm font-medium text-black transition-colors hover:bg-black/5"
        >
          Back to Flow
        </Link>
      </div>
    </div>
  );
}

// Portfolio companies, listed on their own tab so the diligence queue stays a queue
// of live work. Rendered as a plain roster rather than the Flow table because the
// inbound status vocabulary has no portfolio state, so the shared row would label an
// investment "New"; identity plus a way back into the record is all this needs.
function PortfolioRoster({ deals }: { deals: InboundDeal[] }) {
  if (deals.length === 0) {
    return (
      <div className="border border-dashed border-black/25 px-4 py-10 text-center">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          No portfolio companies yet
        </span>
      </div>
    );
  }

  return (
    <div className="border border-dashed border-black/25 bg-background">
      {deals.map((deal) => {
        const oneLiner = deal.elevatorPitch ?? deal.description;
        const meta = [deal.industry, deal.stage].filter(Boolean).join(" · ");
        return (
          <Link
            key={deal.id}
            href={`/clarity/${deal.id}`}
            className="group relative flex items-center justify-between gap-4 border-black/15 border-b border-dashed py-3.5 pr-9 pl-4 transition-colors last:border-b-0 hover:bg-black/[0.03]"
          >
            <span className="min-w-0">
              <span className="block truncate font-medium text-black">
                {deal.company ?? <span className="text-black/40">Untitled investment</span>}
              </span>
              {oneLiner ? (
                <span className="mt-0.5 block line-clamp-1 text-sm leading-snug text-black/70">
                  {oneLiner}
                </span>
              ) : null}
            </span>
            {meta ? (
              <span
                className="shrink-0 text-[10px] uppercase tracking-[0.2em] text-black/45"
                style={monoFont}
              >
                {meta}
              </span>
            ) : null}
            <ChevronRight
              size={16}
              strokeWidth={1.5}
              aria-hidden="true"
              className="-translate-y-1/2 absolute top-1/2 right-3 text-black/40 opacity-0 transition-opacity group-hover:opacity-100"
            />
          </Link>
        );
      })}
    </div>
  );
}

// Clicking a diligence item opens its dedicated investment screen (/clarity/[id]),
// the DD workspace, rather than the old inline drawer.
export function DiligenceList({
  deals,
  portfolio,
}: {
  deals: InboundDeal[];
  portfolio: InboundDeal[];
}) {
  const router = useRouter();
  // Land on the portfolio when the queue is empty: a fund whose only deal was
  // promoted would otherwise open Clarity on an empty screen.
  const [tab, setTab] = useState<Tab>(
    deals.length === 0 && portfolio.length > 0 ? "portfolio" : "diligence",
  );
  if (deals.length === 0 && portfolio.length === 0) return <EmptyState />;

  const select = (deal: InboundDeal) => router.push(`/clarity/${deal.id}`);

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "diligence", label: "In diligence", count: deals.length },
    { key: "portfolio", label: "In portfolio", count: portfolio.length },
  ];

  return (
    <div className="px-4 py-6 md:px-6">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-2xl font-medium tracking-tight text-black">Diligence</h1>
        <span
          className="text-[10px] uppercase tracking-[0.25em] text-black/45 tabular-nums"
          style={monoFont}
        >
          {tab === "diligence"
            ? `${deals.length} in diligence`
            : `${portfolio.length} in portfolio`}
        </span>
      </div>

      {/* Same underline tab register as Flow's status filters. */}
      <div className="mb-4 flex flex-wrap gap-1">
        {tabs.map((t) => {
          const active = t.key === tab;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-1.5 border-b-2 px-2.5 pb-1.5 text-xs transition-colors active:scale-[0.98] ${
                active
                  ? "border-black font-medium text-black"
                  : "border-transparent text-black/50 hover:text-black"
              }`}
            >
              {t.label}
              <span className="text-[10px] text-black/40 tabular-nums" style={monoFont}>
                {t.count}
              </span>
            </button>
          );
        })}
      </div>

      {tab === "portfolio" ? (
        <PortfolioRoster deals={portfolio} />
      ) : (
        <>
          {/* Dense table on wide screens, card list otherwise. Click navigates to the screen. */}
          <div className="hidden xl:block">
            <InboundTable deals={deals} selectedId={null} onSelect={select} />
          </div>
          <div className="xl:hidden">
            <InboundCards deals={deals} selectedId={null} onSelect={select} />
          </div>
        </>
      )}
    </div>
  );
}
