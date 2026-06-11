"use client";

import { ArrowLeft, ExternalLink, Mail, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { formatReceived } from "@/components/flow/inbound-format";
import { ReviewQueue } from "@/components/pulse/review-queue";
import { monoFont } from "@/lib/brand-styles";
import type { ObservationView, PulseCompanyWorkspace } from "@/lib/pulse/queries";
import { AddUpdateModal } from "./add-update-modal";
import { BriefPanel } from "./brief-panel";
import { ChaseModal } from "./chase-modal";
import { CompanySettingsPanel } from "./company-settings-panel";
import { LedgerPanel } from "./ledger-panel";
import { UpdatesPanel } from "./updates-panel";

type Tab = "brief" | "ledger" | "updates" | "review" | "settings";

// An update still moving through intake -> parse -> extraction.
const WORKING_STATUSES = ["received", "parsing", "parsed", "extracting"];

// Ink-only pill for non-active companies (active gets nothing).
const STATUS_PILL: Record<"paused" | "exited", string> = {
  paused: "border-black/40 text-black/70",
  exited: "border-black/15 text-black/35",
};

export function CompanyView({ workspace }: { workspace: PulseCompanyWorkspace }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("brief");
  const [addOpen, setAddOpen] = useState(false);
  const [chaseOpen, setChaseOpen] = useState(false);
  const { company } = workspace;

  const updatesWorking = workspace.updates.some((u) => WORKING_STATUSES.includes(u.status));
  const briefBuilding =
    workspace.brief?.status === "queued" || workspace.brief?.status === "running";

  // While anything is still being read or written, keep the screen current.
  const polling = updatesWorking || briefBuilding;
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [polling, router]);

  // Review tab data: each pending observation attached to its update; only
  // updates that still have something to confirm enter the queue.
  const reviewUpdates = useMemo(() => {
    const byUpdate = new Map<string, ObservationView[]>();
    for (const o of workspace.pending) {
      const list = byUpdate.get(o.updateId) ?? [];
      list.push(o);
      byUpdate.set(o.updateId, list);
    }
    return workspace.updates
      .filter((u) => byUpdate.has(u.id))
      .map((u) => ({ ...u, pendingObservations: byUpdate.get(u.id) ?? [] }));
  }, [workspace.updates, workspace.pending]);

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "brief", label: "Brief" },
    { key: "ledger", label: "Ledger", count: workspace.ledger.length || undefined },
    { key: "updates", label: "Updates", count: workspace.updates.length || undefined },
    { key: "review", label: "Review", count: workspace.pending.length || undefined },
    { key: "settings", label: "Settings" },
  ];

  const cadenceLabel = `${company.cadence === "quarterly" ? "Quarterly" : "Monthly"} updates · ${company.cadenceDueDays} days to deliver`;

  return (
    <div className="px-4 py-6 md:px-6">
      {/* Back link */}
      <Link
        href="/pulse"
        className="mb-4 inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.2em] text-black/45 transition-colors hover:text-black"
        style={monoFont}
      >
        <ArrowLeft size={13} strokeWidth={1.5} aria-hidden="true" />
        Pulse
      </Link>

      {/* Header */}
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b border-dashed border-black/25 pb-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-medium tracking-tight text-black">{company.name}</h1>
            {updatesWorking ? (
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
            {company.status !== "active" ? (
              <span
                className={`inline-flex h-5 items-center whitespace-nowrap rounded-full border px-2 text-[10px] uppercase tracking-[0.15em] ${STATUS_PILL[company.status]}`}
              >
                {company.status}
              </span>
            ) : null}
            <span className="normal-case tracking-normal">{cadenceLabel}</span>
            {company.domain ? (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={`https://${company.domain}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 normal-case tracking-normal text-black/55 transition-colors hover:text-black"
                >
                  {company.domain}
                  <ExternalLink size={11} strokeWidth={1.5} aria-hidden="true" />
                </a>
              </>
            ) : null}
            {company.lastUpdateAt ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="normal-case tracking-normal tabular-nums">
                  Last update {formatReceived(company.lastUpdateAt)}
                </span>
              </>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-black/25 px-3 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
          >
            <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
            Add an update
          </button>
          <button
            type="button"
            onClick={() => setChaseOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-black/25 px-3 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98]"
          >
            <Mail size={13} strokeWidth={1.5} aria-hidden="true" />
            Draft a nudge
          </button>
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
        {tab === "brief" ? (
          <BriefPanel
            companyId={company.id}
            brief={workspace.brief}
            flags={workspace.flags}
            derived={workspace.derived}
          />
        ) : null}
        {tab === "ledger" ? (
          <LedgerPanel
            ledger={workspace.ledger}
            derived={workspace.derived}
            dataQuality={workspace.dataQuality}
          />
        ) : null}
        {tab === "updates" ? (
          <UpdatesPanel updates={workspace.updates} onAdd={() => setAddOpen(true)} />
        ) : null}
        {tab === "review" ? (
          <ReviewQueue
            updates={reviewUpdates}
            companies={[{ id: company.id, name: company.name }]}
            compact
          />
        ) : null}
        {tab === "settings" ? <CompanySettingsPanel company={company} /> : null}
      </div>

      <AddUpdateModal companyId={company.id} open={addOpen} onClose={() => setAddOpen(false)} />
      <ChaseModal
        companyId={company.id}
        chase={workspace.chase}
        open={chaseOpen}
        onClose={() => setChaseOpen(false)}
      />
    </div>
  );
}
