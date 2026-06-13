"use client";

// The live assemble timeline: named lanes rendered from REAL qc_run_steps rows
// (the orchestration is the theater; nothing here is invented). The frame's
// single orange accent is the thin progress bar; the green dot is reserved for
// the live lane, per brand law. The progress hook self-stops once the run
// settles.

import { useVistaProgress } from "@/hooks/use-vista-progress";
import { monoFont } from "@/lib/brand-styles";
import type { QuarterRunView } from "@/lib/quarter/queries";

// Map the orchestration's step names onto plain titles. The tear_* steps all
// fold into a single "Tear sheets" lane title.
function laneTitle(step: string): string {
  if (step.startsWith("tear_")) return "Tear sheets";
  switch (step) {
    case "gate":
      return "Checking the inputs";
    case "math":
      return "Fund arithmetic, in code";
    case "reconcile":
      return "The check against the administrator";
    case "letter":
      return "Drafting the letter";
    default:
      return step.replace(/_/g, " ");
  }
}

function StatusDot({ status }: { status: string }) {
  if (status === "running") {
    return <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#00c758]" />;
  }
  if (status === "succeeded") {
    return <span className="h-1.5 w-1.5 rounded-full bg-black" />;
  }
  if (status === "failed") {
    return <span className="h-1.5 w-1.5 rounded-full border border-black bg-transparent" />;
  }
  return <span className="h-1.5 w-1.5 rounded-full border border-black/25 bg-transparent" />;
}

export function RunTimeline({ run }: { run: QuarterRunView }) {
  // The poller refreshes the server snapshot while the run is active, then
  // self-stops; this component re-renders from the fresh `run` prop.
  useVistaProgress(run.id, run.status === "queued" || run.status === "running");

  const steps = run.steps;
  const done = steps.filter((s) => s.status === "succeeded").length;
  const progress = steps.length > 0 ? Math.round((done / steps.length) * 100) : 0;
  const failed = run.status === "failed";

  return (
    <div className="border border-dashed border-black/25 bg-background">
      <div className="flex items-center justify-between border-b border-dashed border-black/15 px-5 py-3">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          {failed
            ? "Assembly interrupted"
            : run.status === "succeeded"
              ? "The quarter is assembled"
              : "Assembling the quarter"}
        </span>
        <span className="text-[11px] text-black/40 tabular-nums" style={monoFont}>
          {done}/{steps.length}
        </span>
      </div>

      {/* The frame's single orange accent: a 1px working line. */}
      <div className="h-px w-full bg-black/10">
        <div
          className="h-px bg-[#ffaa40] transition-[width] duration-700 ease-out motion-reduce:transition-none"
          style={{ width: `${progress}%` }}
        />
      </div>

      <ol>
        {steps.map((step, i) => (
          <li
            // biome-ignore lint/suspicious/noArrayIndexKey: steps are positional and tear_* names repeat
            key={`${step.step}-${i}`}
            className="flex items-baseline gap-3 border-b border-dashed border-black/10 px-5 py-2.5 last:border-b-0"
          >
            <span className="flex w-3 shrink-0 justify-center">
              <StatusDot status={step.status} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span
                className={`text-sm ${step.status === "queued" ? "text-black/35" : "text-black"}`}
              >
                {step.title ?? laneTitle(step.step)}
              </span>
              {step.summary ? (
                <span className="truncate text-[11px] text-black/40" style={monoFont}>
                  {step.summary}
                </span>
              ) : null}
            </div>
          </li>
        ))}
      </ol>

      {failed ? (
        <div className="border-t border-dashed border-black/15 px-5 py-3">
          <p className="text-sm text-black/60">
            {run.error ? `${run.error} ` : ""}The next sweep retries automatically; finished stages
            are kept.
          </p>
        </div>
      ) : null}
    </div>
  );
}
