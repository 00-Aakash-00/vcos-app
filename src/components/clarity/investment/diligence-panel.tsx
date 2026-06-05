"use client";

import { CheckCircle2, Loader2, ScanSearch, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useDdProgress } from "@/hooks/use-dd-progress";
import { monoFont } from "@/lib/brand-styles";
import { startDdRun } from "@/lib/clarity/dd/actions";
import type { DdProgress, DdStepView } from "@/lib/clarity/dd/queries";
import { WORKSTREAMS } from "@/lib/clarity/dd/workstreams";
import { MemoDocument } from "./memo-document";

function StepStatus({ status }: { status: string }) {
  if (status === "succeeded")
    return (
      <CheckCircle2 size={15} strokeWidth={1.5} className="text-black/55" aria-hidden="true" />
    );
  if (status === "failed")
    return (
      <TriangleAlert size={15} strokeWidth={1.5} className="text-black/45" aria-hidden="true" />
    );
  if (status === "running")
    return (
      <Loader2
        size={15}
        strokeWidth={1.5}
        className="animate-spin text-black/55"
        aria-hidden="true"
      />
    );
  return <span className="block h-2 w-2 rounded-full bg-black/20" aria-hidden="true" />;
}

// Light live-progress row (the full detail renders in the memo once complete).
function WorkstreamRow({ label, step }: { label: string; step: DdStepView | undefined }) {
  const status = step?.status ?? "queued";
  const claims = step?.findings?.claims?.length ?? 0;
  const flags = step?.findings?.redFlags?.length ?? 0;
  return (
    <li className="flex items-center gap-3 border-black/15 border-b border-dashed px-4 py-3 last:border-b-0">
      <span className="flex h-5 w-5 items-center justify-center">
        <StepStatus status={status} />
      </span>
      <span className="flex-1 text-sm font-medium text-black">{label}</span>
      {status === "succeeded" ? (
        <span
          className="text-[10px] text-black/40 uppercase tracking-[0.15em] tabular-nums"
          style={monoFont}
        >
          {claims} claims . {flags} flags
        </span>
      ) : (
        <span className="text-[10px] text-black/40 uppercase tracking-[0.2em]" style={monoFont}>
          {status}
        </span>
      )}
    </li>
  );
}

export function DiligencePanel({
  companyProfileId,
  initialProgress,
}: {
  companyProfileId: string;
  initialProgress: DdProgress;
}) {
  const { progress, refresh, active } = useDdProgress(companyProfileId, initialProgress);
  const [starting, setStarting] = useState(false);
  const run = progress.run;
  const report = run?.report ?? null;
  const stepByKey = new Map(progress.steps.map((s) => [s.workstream, s]));
  const done = progress.steps.filter(
    (s) => s.status === "succeeded" || s.status === "failed",
  ).length;
  const pct = Math.round((done / WORKSTREAMS.length) * 100);
  const isRunning = active || run?.status === "running" || run?.status === "queued";

  async function start() {
    setStarting(true);
    try {
      const res = await startDdRun(companyProfileId);
      if (res.ok) {
        toast("Diligence started");
        await refresh();
      } else {
        toast.error(res.error);
      }
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-medium text-black text-lg tracking-tight">Due-diligence report</h2>
          <p className="text-black/55 text-sm">
            A swarm of specialist analysts researches the deal and writes the IC memo.
          </p>
        </div>
        <button
          type="button"
          disabled={starting || isRunning}
          onClick={start}
          className="inline-flex h-11 items-center gap-2 rounded-md bg-black px-5 font-medium text-sm text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {starting || isRunning ? (
            <Loader2 size={16} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
          ) : (
            <ScanSearch size={16} strokeWidth={1.5} aria-hidden="true" />
          )}
          {isRunning ? "Running" : report ? "Re-run report" : "Run diligence report"}
        </button>
      </div>

      {/* Live progress (the single orange accent) */}
      {isRunning ? (
        <div className="border border-black/25 border-dashed p-4">
          <div
            className="mb-2 flex items-center justify-between text-[10px] text-black/45 uppercase tracking-[0.2em]"
            style={monoFont}
          >
            <span>Researching {WORKSTREAMS.length} workstreams</span>
            <span className="tabular-nums">{pct}%</span>
          </div>
          <div className="h-1 w-full overflow-hidden bg-black/10">
            <div
              className="h-full bg-brand-orange transition-[width] duration-500 ease-out"
              style={{ width: `${pct}%` }}
            />
          </div>
          <ul className="mt-3 border border-black/15 border-dashed">
            {WORKSTREAMS.map((ws) => (
              <WorkstreamRow key={ws.key} label={ws.label} step={stepByKey.get(ws.key)} />
            ))}
          </ul>
        </div>
      ) : null}

      {!run ? (
        <div className="border border-black/25 border-dashed px-5 py-12 text-center">
          <ScanSearch
            size={28}
            strokeWidth={1.5}
            aria-hidden="true"
            className="mx-auto text-black/30"
          />
          <p className="mt-3 text-black/60 text-sm">
            No report yet. Upload the data room, then run diligence.
          </p>
        </div>
      ) : null}

      {run?.status === "failed" ? (
        <div className="border border-black/25 border-dashed px-4 py-3 text-black/60 text-sm">
          {run.error ?? "The run failed. Try again."}
        </div>
      ) : null}

      {report ? <MemoDocument report={report} steps={progress.steps} /> : null}
    </div>
  );
}
