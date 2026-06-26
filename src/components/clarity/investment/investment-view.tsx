"use client";

import { ArrowLeft, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AskClarity } from "@/components/clarity/chat/ask-clarity";
import { InboundStatusPill } from "@/components/flow/inbound-status-pill";
import { TrackInPulse } from "@/components/pulse/track-in-pulse";
import { TrackInVista } from "@/components/vista/track-in-vista";
import { useDdProgress } from "@/hooks/use-dd-progress";
import { monoFont } from "@/lib/brand-styles";
import type { DdProgress } from "@/lib/clarity/dd/queries";
import type { GeneratedDocView } from "@/lib/clarity/docgen/queries";
import type { ClarityDoc } from "@/lib/clarity/documents/queries";
import type { ValuationView } from "@/lib/clarity/valuation/queries";
import type { CompanyWikiView } from "@/lib/clarity/wiki/queries";
import type { InboundDeal } from "@/lib/inbound/deals";
import { CompanyWikiPanel } from "./company-wiki-panel";
import { DataRoomPanel } from "./data-room-panel";
import { DiligencePanel } from "./diligence-panel";
import { DocgenPanel } from "./docgen-panel";
import { OverviewPanel } from "./overview-panel";
import { ValuationPanel } from "./valuation-panel";

type Tab = "overview" | "wiki" | "dataroom" | "diligence" | "valuation" | "documents";

export function InvestmentView({
  deal,
  progress,
  documents,
  valuations,
  generatedDocs,
  wiki,
  pulseCompanyId = null,
  qcPositionId = null,
}: {
  deal: InboundDeal;
  progress: DdProgress;
  documents: ClarityDoc[];
  valuations: ValuationView[];
  generatedDocs: GeneratedDocView[];
  wiki: CompanyWikiView | null;
  pulseCompanyId?: string | null;
  qcPositionId?: string | null;
}) {
  const [tab, setTab] = useState<Tab>("diligence");
  // Surface a live status dot in the header while a run is active.
  const { active } = useDdProgress(deal.id, progress);

  // A document still parsing or being analyzed means a wiki rebuild is imminent; the
  // Wiki panel uses this to keep polling so it refreshes without a manual reload.
  const docsWorking = documents.some(
    (d) =>
      d.parseStatus === "parsing" ||
      d.parseStatus === "queued" ||
      (d.parseStatus === "parsed" &&
        (d.analysisStatus === "pending" || d.analysisStatus === "running")),
  );

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "overview", label: "Overview" },
    { key: "wiki", label: "Wiki" },
    { key: "dataroom", label: "Data room", count: documents.length },
    { key: "diligence", label: "Diligence" },
    { key: "valuation", label: "Valuation", count: valuations.length || undefined },
    { key: "documents", label: "Documents", count: generatedDocs.length || undefined },
  ];

  return (
    <div className="px-4 py-6 md:px-6">
      {/* Back link */}
      <Link
        href="/clarity"
        className="mb-4 inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-black/45 transition-colors hover:text-black"
        style={monoFont}
      >
        <ArrowLeft size={13} strokeWidth={1.5} aria-hidden="true" />
        Clarity
      </Link>

      {/* Header */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-dashed border-black/25 pb-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-medium tracking-tight text-black">
              {deal.company ?? "Untitled investment"}
            </h1>
            {active ? (
              <span
                className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-green"
                aria-hidden="true"
              />
            ) : null}
          </div>
          <div
            className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] uppercase tracking-[0.2em] text-black/45"
            style={monoFont}
          >
            <InboundStatusPill status={deal.status} />
            {deal.stage ? <span className="normal-case tracking-normal">{deal.stage}</span> : null}
            {deal.website ? (
              <>
                <span aria-hidden="true">.</span>
                <a
                  href={deal.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 normal-case tracking-normal text-black/55 transition-colors hover:text-black"
                >
                  {deal.domain ?? "website"}
                  <ExternalLink size={11} strokeWidth={1.5} aria-hidden="true" />
                </a>
              </>
            ) : null}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <TrackInPulse
            profileId={deal.id}
            pulseCompanyId={pulseCompanyId}
            dealStatus={deal.status}
          />
          <TrackInVista profileId={deal.id} qcPositionId={qcPositionId} dealStatus={deal.status} />
          <AskClarity
            deal={deal}
            docCount={documents.length}
            hasReport={Boolean(progress.run?.report)}
          />
        </div>
      </div>

      {/* Tabs */}
      <div className="mb-5 flex gap-1 overflow-x-auto border-b border-dashed border-black/25">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
              tab === t.key
                ? "border-black text-black"
                : "border-transparent text-black/50 hover:text-black"
            }`}
          >
            {t.label}
            {t.count !== undefined ? (
              <span className="text-[10px] tabular-nums text-black/35" style={monoFont}>
                {t.count}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {/* Panels (keyed on tab so the entrance animation replays on switch) */}
      <div key={tab} className="clarity-fade-in">
        {tab === "overview" ? <OverviewPanel deal={deal} /> : null}
        {tab === "wiki" ? (
          <CompanyWikiPanel wiki={wiki} docCount={documents.length} docsWorking={docsWorking} />
        ) : null}
        {tab === "dataroom" ? (
          <DataRoomPanel companyProfileId={deal.id} documents={documents} />
        ) : null}
        {tab === "diligence" ? (
          <DiligencePanel companyProfileId={deal.id} initialProgress={progress} />
        ) : null}
        {tab === "valuation" ? (
          <ValuationPanel companyProfileId={deal.id} stage={deal.stage} valuations={valuations} />
        ) : null}
        {tab === "documents" ? (
          <DocgenPanel companyProfileId={deal.id} documents={generatedDocs} />
        ) : null}
      </div>
    </div>
  );
}
