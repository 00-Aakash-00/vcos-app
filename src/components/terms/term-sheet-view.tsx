"use client";

// The term-sheet workspace. While the analysis runs, the run timeline is the
// stage and clause cards stream in beneath it as stages land; once settled, the
// verdict frame leads. The single orange accent per state: the progress line
// while running, the verdict figures once ready.

import { ArrowLeft, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Markdown } from "@/components/clarity/investment/markdown";
import { useTermsProgress } from "@/hooks/use-terms-progress";
import { monoFont, serifFont } from "@/lib/brand-styles";
import { rerunTermSheetAnalysis } from "@/lib/terms/actions";
import { verdictCopy } from "@/lib/terms/format";
import type { TermSheetDetail } from "@/lib/terms/queries";
import { ClauseLedger } from "./clause-ledger";
import { DraftPanel } from "./draft-panel";
import { InjectionBanner } from "./injection-banner";
import { PlaybookPanel } from "./playbook-panel";
import { TermsRunTimeline } from "./terms-run-timeline";
import { WaterfallSimulator } from "./waterfall-simulator";

type Tab = "analysis" | "simulator" | "playbook" | "draft" | "document";

function metaLine(detail: TermSheetDetail): string | null {
  const meta = (detail.summary?.meta ?? null) as Record<string, unknown> | null;
  if (!meta) return null;
  const parts = [
    typeof meta.companyName === "string" ? meta.companyName : null,
    typeof meta.investorName === "string" ? `from ${meta.investorName}` : null,
    typeof meta.seriesLabel === "string" ? meta.seriesLabel : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function TermSheetView({ initial }: { initial: TermSheetDetail }) {
  const router = useRouter();
  const detail = useTermsProgress(initial);
  const [pending, startTransition] = useTransition();
  const [tab, setTab] = useState<Tab>(initial.side === "issued" ? "document" : "analysis");

  // The run that owns the stage: an in-flight run of any kind, else a failed
  // one (so the error lanes stay visible), else the most recent.
  const activeRun =
    detail.runs.find((r) => r.status === "queued" || r.status === "running") ??
    detail.runs.find((r) => r.status === "failed") ??
    detail.runs[0] ??
    null;
  const running =
    detail.status === "processing" ||
    activeRun?.status === "queued" ||
    activeRun?.status === "running";
  const settledOk = detail.status === "ready" && activeRun?.status === "succeeded";
  const verdict = verdictCopy(detail.summary);
  const counts = detail.summary?.counts ?? null;

  const rerun = () =>
    startTransition(async () => {
      const res = await rerunTermSheetAnalysis(detail.id);
      if (res.ok) {
        toast.success("Analysis restarted.");
        router.refresh();
      } else toast.error(res.error);
    });

  // Clamp the tab to the set valid for this sheet's side, so an impossible
  // combination can never fall through to the wrong panel.
  const safeTab: Tab =
    detail.side === "issued"
      ? tab === "analysis"
        ? "analysis"
        : "document"
      : tab === "document"
        ? "analysis"
        : tab;

  return (
    <div className="vcos-rise mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 pb-20 md:px-6">
      <div className="flex items-center justify-between">
        <Link
          href="/terms"
          className="flex items-center gap-2 text-[11px] text-black/45 uppercase tracking-[0.25em] transition-colors hover:text-black"
          style={monoFont}
        >
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.5} />
          All term sheets
        </Link>
        {!running ? (
          <button
            type="button"
            onClick={rerun}
            disabled={pending}
            className="flex items-center gap-1.5 text-[11px] text-black/45 uppercase tracking-[0.25em] transition-colors hover:text-black disabled:opacity-45"
            style={monoFont}
          >
            <RefreshCw aria-hidden="true" className="h-3 w-3" strokeWidth={1.5} />
            Re-run
          </button>
        ) : null}
      </div>

      <header className="flex flex-col gap-1">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          {detail.side === "issued"
            ? "Drafted term sheet · issued"
            : "Term sheet analysis · received"}
        </span>
        <h1 className="font-medium text-3xl text-black tracking-tighter md:text-4xl">
          {detail.title ?? "Untitled term sheet"}
        </h1>
        {metaLine(detail) ? <p className="text-black/55 text-sm">{metaLine(detail)}</p> : null}
      </header>

      {detail.injectionDetected ? <InjectionBanner /> : null}

      {settledOk && detail.summary?.verdict ? (
        <section className="border border-black/25 border-dashed px-6 py-6">
          <p className="font-semibold text-3xl text-black italic md:text-4xl" style={serifFont}>
            {verdict.headline}
          </p>
          <p className="mt-2 max-w-prose text-black/70 text-sm leading-snug md:text-base">
            {verdict.sub}
          </p>
          {counts ? (
            <p
              className="mt-4 text-[11px] text-black/45 uppercase tracking-[0.2em] tabular-nums"
              style={monoFont}
            >
              <span className="text-[#ffaa40]">
                {detail.summary?.flags.red_flag ?? 0} red flags
              </span>
              {" · "}
              {counts.confirmed > 0 ? `${counts.confirmed} confirmed · ` : ""}
              {counts.found} found · {counts.inferred} inferred · {counts.missing} missing
            </p>
          ) : null}
        </section>
      ) : null}

      {activeRun && (running || activeRun.status === "failed") ? (
        <TermsRunTimeline run={activeRun} />
      ) : null}

      {detail.status === "failed" ? (
        <div className="border border-black/25 border-dashed px-5 py-4">
          <p className="text-black/60 text-sm">
            This document could not be analyzed. Re-run it, or paste the text instead.
          </p>
        </div>
      ) : null}

      {detail.clauses.length > 0 ? (
        <>
          <nav aria-label="Sheet views" className="flex gap-5 border-black/15 border-b pb-2">
            {(detail.side === "issued"
              ? ([
                  ["document", "Document"],
                  ["analysis", "Positions"],
                ] as [Tab, string][])
              : ([
                  ["analysis", "Analysis"],
                  ["simulator", "Simulator"],
                  ["playbook", "Playbook"],
                  ["draft", "Draft the counter"],
                ] as [Tab, string][])
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`text-[11px] uppercase tracking-[0.25em] transition-colors ${
                  safeTab === key ? "text-black" : "text-black/40 hover:text-black/70"
                }`}
                style={monoFont}
              >
                {label}
              </button>
            ))}
          </nav>
          {safeTab === "document" ? (
            detail.documentMarkdown ? (
              <div className="border border-black/25 border-dashed px-6 py-6">
                <Markdown>{detail.documentMarkdown}</Markdown>
              </div>
            ) : (
              <p className="text-black/45 text-sm">The document is still being authored.</p>
            )
          ) : safeTab === "analysis" ? (
            <ClauseLedger clauses={detail.clauses} />
          ) : safeTab === "simulator" ? (
            <WaterfallSimulator detail={detail} />
          ) : safeTab === "playbook" ? (
            <PlaybookPanel detail={detail} />
          ) : (
            <DraftPanel detail={detail} />
          )}
        </>
      ) : null}

      <p className="text-[11px] text-black/35 leading-snug">
        Educational analysis against published market norms, not legal advice. Benchmarks come from
        Venture Deals (Feld and Mendelson); have counsel review before signing.
      </p>
    </div>
  );
}
