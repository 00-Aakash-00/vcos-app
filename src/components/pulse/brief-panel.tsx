"use client";

import { Copy, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Markdown } from "@/components/clarity/investment/markdown";
import { formatReceived } from "@/components/flow/inbound-format";
import { monoFont } from "@/lib/brand-styles";
import { refreshBriefPage } from "@/lib/pulse/actions";
import type { BriefPageView, DerivedRowView, PulseFlagView } from "@/lib/pulse/queries";

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-2 text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </p>
  );
}

// Ink-only severity pills; critical inverts to a filled chip.
const SEVERITY_PILL: Record<PulseFlagView["severity"], string> = {
  watch: "border-black/40 text-black/60",
  warn: "border-black/70 text-black/80",
  critical: "border-transparent bg-black text-white",
};

// One dashed row per open flag. The frame's single purple is the severity word
// on the most severe critical flag only.
function FlagsSection({ flags }: { flags: PulseFlagView[] }) {
  const firstCriticalId = flags.find((f) => f.severity === "critical")?.id;
  return (
    <div>
      <SectionLabel>Open flags</SectionLabel>
      <div className="border border-dashed border-black/25">
        {flags.map((flag) => (
          <div
            key={flag.id}
            className="border-b border-dashed border-black/15 px-4 py-3 last:border-b-0"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full border px-2 text-[10px] uppercase tracking-[0.15em] ${SEVERITY_PILL[flag.severity]} ${
                  flag.id === firstCriticalId ? "text-brand-purple" : ""
                }`}
                style={monoFont}
              >
                {flag.severity}
              </span>
              <span className="min-w-0 flex-1 text-sm leading-snug text-black/75">{flag.copy}</span>
              <span className="shrink-0 text-[10px] tabular-nums text-black/40" style={monoFont}>
                {formatReceived(flag.firedAt)}
              </span>
            </div>
            {flag.web.length > 0 ? (
              <div className="mt-2 flex flex-col gap-1.5 border-black/15 border-l-2 pl-3">
                {flag.web.map((w) => (
                  <div key={w.url}>
                    <a
                      href={w.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium text-black underline decoration-black/30 underline-offset-2 transition-colors hover:decoration-black"
                    >
                      {w.title}
                    </a>
                    <p className="mt-0.5 text-xs leading-snug text-black/55">{w.snippet}</p>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}

export function BriefPanel({
  companyId,
  brief,
  flags,
  derived,
}: {
  companyId: string;
  brief: BriefPageView | null;
  flags: PulseFlagView[];
  derived: DerivedRowView[];
}) {
  const router = useRouter();
  const [refreshing, setRefreshing] = useState(false);

  // The frame's single orange: implied runway under nine months.
  const runway = derived.find((d) => d.label === "Implied runway") ?? null;
  const runwayMonths = runway ? Number.parseFloat(runway.display) : Number.NaN;
  const runwayLow = Number.isFinite(runwayMonths) && runwayMonths < 9;

  async function copyBrief() {
    try {
      await navigator.clipboard.writeText(brief?.markdown ?? "");
      toast("Brief copied.");
    } catch {
      toast.error("Could not copy. Select the text instead.");
    }
  }

  async function onRefresh() {
    setRefreshing(true);
    try {
      const res = await refreshBriefPage(companyId);
      if (res.ok) {
        toast("Rewriting the brief from the ledger.");
        router.refresh();
      } else toast.error(res.error);
    } catch {
      // A rejected action (dropped request, killed invocation) used to leave
      // the click with no feedback at all.
      toast.error("Could not reach the server. Try again.");
    } finally {
      setRefreshing(false);
    }
  }

  const building = brief?.status === "queued" || brief?.status === "running";

  return (
    <div className="flex flex-col gap-5">
      {brief === null ? (
        <div className="border border-dashed border-black/25 px-5 py-12 text-center">
          <p className="text-sm font-medium text-black/70">No brief yet.</p>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-snug text-black/50">
            The Monday brief builds itself from confirmed figures. Confirm a few updates and it will
            be here Monday morning.
          </p>
        </div>
      ) : building ? (
        <div className="border border-dashed border-black/25 px-5 py-12">
          <div className="mx-auto flex w-fit items-center gap-2">
            <span
              className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-green"
              aria-hidden="true"
            />
            <span
              className="text-[10px] uppercase tracking-[0.25em] text-black/45"
              style={monoFont}
            >
              Writing the brief
            </span>
          </div>
        </div>
      ) : (
        <div className="border border-dashed border-black/25">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-dashed border-black/25 px-5 py-4">
            <div className="min-w-0">
              <p className="text-[10px] tabular-nums text-black/40" style={monoFont}>
                {brief.builtAt ? `Built ${formatReceived(brief.builtAt)} · ` : ""}
                {brief.weekOf ? `week of ${formatReceived(brief.weekOf)} · ` : ""}
                from {brief.sourceCount} extracted updates
              </p>
              {brief.status === "fallback" ? (
                <p className="mt-1 text-[10px] text-black/40" style={monoFont}>
                  Built from the ledger directly this week.
                </p>
              ) : null}
              {runway?.display ? (
                <p className="mt-1.5 text-sm text-black/70">
                  Implied runway{" "}
                  <span
                    className={`font-medium tabular-nums ${runwayLow ? "text-brand-orange" : "text-black"}`}
                    style={monoFont}
                  >
                    {runway.display}
                  </span>
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={copyBrief}
                className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-black/55 transition-[transform,color] hover:text-black active:scale-[0.98]"
              >
                <Copy size={12} strokeWidth={1.5} aria-hidden="true" />
                Copy
              </button>
              <button
                type="button"
                disabled={refreshing}
                onClick={onRefresh}
                className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-black/55 transition-[transform,color] hover:text-black active:scale-[0.98] disabled:opacity-45"
              >
                <RefreshCw
                  size={12}
                  strokeWidth={1.5}
                  aria-hidden="true"
                  className={refreshing ? "animate-spin" : ""}
                />
                Refresh
              </button>
            </div>
          </div>
          <div className="px-5 py-5 sm:px-6">
            <div className="mx-auto max-w-3xl">
              <Markdown>{brief.markdown ?? ""}</Markdown>
            </div>
          </div>
        </div>
      )}

      {flags.length > 0 ? <FlagsSection flags={flags} /> : null}

      {brief && !building ? (
        <p className="text-[10px] text-black/45" style={monoFont}>
          Every line traces to a confirmed figure or a founder update. You decide what it means.
        </p>
      ) : null}
    </div>
  );
}
