"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { InboundCards } from "@/components/flow/inbound-cards";
import { InboundTable } from "@/components/flow/inbound-table";
import { monoFont } from "@/lib/brand-styles";
import type { InboundDeal } from "@/lib/inbound/deals";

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

// Clicking a diligence item opens its dedicated investment screen (/clarity/[id]),
// the DD workspace, rather than the old inline drawer.
export function DiligenceList({ deals }: { deals: InboundDeal[] }) {
  const router = useRouter();
  if (deals.length === 0) return <EmptyState />;

  const select = (deal: InboundDeal) => router.push(`/clarity/${deal.id}`);

  return (
    <div className="px-4 py-6 md:px-6">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-2xl font-medium tracking-tight text-black">Diligence</h1>
        <span
          className="text-[10px] uppercase tracking-[0.25em] text-black/45 tabular-nums"
          style={monoFont}
        >
          {deals.length} in diligence
        </span>
      </div>

      {/* Dense table on wide screens, card list otherwise. Click navigates to the screen. */}
      <div className="hidden xl:block">
        <InboundTable deals={deals} selectedId={null} onSelect={select} />
      </div>
      <div className="xl:hidden">
        <InboundCards deals={deals} selectedId={null} onSelect={select} />
      </div>
    </div>
  );
}
