"use client";

import { Copy, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { monoFont, serifFont } from "@/lib/brand-styles";
import type { PulseOverview } from "@/lib/pulse/queries";
import { AddCompanyModal } from "./add-company-modal";
import { HeatTable } from "./heat-table";
import { PulsePoller } from "./pulse-poller";
import { ReviewQueue } from "./review-queue";
import { UnassignedStrip } from "./unassigned-strip";

// An update in any of these states is still moving through the pipeline; the
// poller keeps the overview fresh until the queue settles.
const WORKING_STATUSES = ["received", "parsing", "parsed", "extracting"];

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </p>
  );
}

// The scope's updates address as a mono chip with a copy affordance.
function AddressChip({ address }: { address: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      toast("Address copied.");
    } catch {
      toast.error("Could not copy. Select the address instead.");
    }
  }
  return (
    <div className="flex min-w-0 items-center gap-1.5 border border-dashed border-black/25 py-1.5 pr-1.5 pl-3">
      <span className="truncate text-xs text-black/70" style={monoFont}>
        {address}
      </span>
      <button
        type="button"
        onClick={copy}
        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-black/45 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98]"
      >
        <Copy size={16} strokeWidth={1.5} aria-hidden="true" />
        <span className="sr-only">Copy the updates address</span>
      </button>
    </div>
  );
}

// The /pulse overview: review queue, heat list, quiet companies.
export function PulseView({ overview }: { overview: PulseOverview }) {
  const [addOpen, setAddOpen] = useState(false);

  const { companies, reviewUpdates, unassigned, updatesAddress } = overview;
  const companyOptions = companies.map((c) => ({ id: c.id, name: c.name }));
  const needsReview = reviewUpdates.length + unassigned.length > 0;
  const quiet = companies
    .filter((c) => c.silentDays != null && c.silentDays > 60)
    .sort((a, b) => (b.silentDays ?? 0) - (a.silentDays ?? 0));
  const working = [...reviewUpdates, ...unassigned].some((u) =>
    WORKING_STATUSES.includes(u.status),
  );

  return (
    <div className="clarity-fade-in px-4 py-6 md:px-6">
      <PulsePoller active={working} />

      {/* Header */}
      <div className="mb-8 flex flex-wrap items-start justify-between gap-x-6 gap-y-4 border-b border-dashed border-black/25 pb-6">
        <div>
          <SectionLabel>VCOS / Pulse 003</SectionLabel>
          <h1 className="mt-2 text-3xl font-medium tracking-tight text-black md:text-4xl">
            Monday,{" "}
            <span className="font-semibold italic" style={serifFont}>
              ready.
            </span>
          </h1>
        </div>
        <div className="flex max-w-md flex-col items-end gap-2">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddOpen(true)}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-md border border-black/25 bg-transparent px-3.5 text-sm font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
            >
              <Plus size={15} strokeWidth={1.5} aria-hidden="true" />
              Add a company
            </button>
            {updatesAddress ? <AddressChip address={updatesAddress} /> : null}
          </div>
          <p className="text-right text-[10px] leading-snug text-black/45" style={monoFont}>
            Forward founder updates here. Pulse reads them; you confirm what counts.
          </p>
        </div>
      </div>

      {/* Zone a: the review queue */}
      {needsReview ? (
        <section className="mb-10">
          <div className="mb-3">
            <SectionLabel>Needs your review</SectionLabel>
            <p className="mt-1 text-sm leading-snug text-black/60">
              Nothing enters the ledger unconfirmed.
            </p>
          </div>
          {unassigned.length > 0 ? (
            <div className="mb-4">
              <UnassignedStrip updates={unassigned} companies={companyOptions} />
            </div>
          ) : null}
          <ReviewQueue updates={reviewUpdates} companies={companyOptions} />
        </section>
      ) : null}

      {/* Zone b: the heat list */}
      <section className="mb-10">
        <div className="mb-3">
          <SectionLabel>Portfolio heat</SectionLabel>
        </div>
        <HeatTable companies={companies} />
      </section>

      {/* Zone c: quiet companies */}
      {quiet.length > 0 ? (
        <section>
          <div className="mb-3">
            <SectionLabel>Quiet companies</SectionLabel>
          </div>
          <div className="flex flex-col gap-2">
            {quiet.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border border-dashed border-black/25 px-4 py-3"
              >
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="truncate text-sm font-medium text-black">{c.name}</span>
                  <span className="text-[11px] text-black/50 tabular-nums" style={monoFont}>
                    No update in {c.silentDays} days
                  </span>
                </div>
                <Link
                  href={`/pulse/${c.id}`}
                  className="inline-flex h-8 shrink-0 items-center justify-center rounded-md border border-black/25 bg-transparent px-3 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
                >
                  Draft a nudge
                </Link>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <AddCompanyModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}

// First run: no companies yet. A single dashed frame that explains the loop
// and hands over the updates address.
export function PulseColdStart({ updatesAddress }: { updatesAddress: string | null }) {
  const [addOpen, setAddOpen] = useState(false);

  return (
    <div className="flex min-h-[80vh] flex-col justify-center px-4 py-6 md:px-6">
      <div className="vcos-rise w-full border border-dashed border-black/25 p-6 sm:p-10 md:p-14">
        <div className="flex items-center justify-between">
          <SectionLabel>VCOS / Pulse</SectionLabel>
          <span className="text-[10px] uppercase tracking-[0.25em] text-black/30" style={monoFont}>
            fig. 003
          </span>
        </div>

        <h1 className="mt-8 max-w-2xl text-3xl font-medium leading-[1.05] tracking-tight text-black md:text-5xl">
          Give your portfolio a{" "}
          <span className="font-semibold italic" style={serifFont}>
            heartbeat.
          </span>
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-snug text-black/60 md:text-base">
          Founder updates land in one address and get read on arrival. Every figure waits for your
          confirmation before it enters the record, so the ledger only ever says what you approved.
        </p>

        {updatesAddress ? (
          <div className="mt-8 flex max-w-xl flex-col gap-2">
            <AddressChip address={updatesAddress} />
            <p className="text-xs leading-snug text-black/50">
              Add this address to the founder update lists you already receive, or forward old
              updates to backfill the record.
            </p>
          </div>
        ) : null}

        <div className="mt-8 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex h-11 items-center justify-center rounded-md bg-black px-5 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98]"
          >
            Add a company
          </button>
          <Link
            href="/clarity"
            className="inline-flex h-11 items-center justify-center rounded-md border border-black/15 bg-transparent px-5 text-sm font-medium text-black transition-colors hover:bg-black/5"
          >
            Open Clarity
          </Link>
        </div>
      </div>

      <AddCompanyModal open={addOpen} onClose={() => setAddOpen(false)} />
    </div>
  );
}
