"use client";

// The live run timeline: named lanes rendered from REAL ts_run_steps rows (the
// orchestration is the theater; nothing here is invented). The single orange
// accent in this frame is the thin progress bar. The green dot is reserved for
// the live lane, per brand law.

import { useEffect, useState } from "react";
import { monoFont } from "@/lib/brand-styles";
import type { TermSheetRunInfo, TermSheetRunStep } from "@/lib/terms/queries";

const ANALYSIS_LANES: { step: string; title: string; sub: string }[] = [
  { step: "extract", title: "Clause extraction", sub: "three independent reads, voted" },
  {
    step: "benchmark",
    title: "Evidence verification and benchmarking",
    sub: "quotes matched in code · Venture Deals norms",
  },
  {
    step: "explain_economics",
    title: "Plain-English briefing · economics",
    sub: "grounded in verified clauses only",
  },
  {
    step: "explain_control",
    title: "Plain-English briefing · control",
    sub: "grounded in verified clauses only",
  },
  {
    step: "explain_other",
    title: "Plain-English briefing · other terms",
    sub: "grounded in verified clauses only",
  },
  { step: "critic", title: "Adversarial second read", sub: "independent counsel hunts misreads" },
];

const PLAYBOOK_LANES: { step: string; title: string; sub: string }[] = [
  {
    step: "strategize",
    title: "Strategy draft",
    sub: "doctrine + flagged clauses + computed economics",
  },
  {
    step: "red_team_counsel",
    title: "Red team · their counsel",
    sub: "the other side attacks the plan",
  },
  {
    step: "red_team_partner",
    title: "Red team · skeptical partner",
    sub: "our own skeptic fixes it",
  },
  { step: "synthesize", title: "Final playbook", sub: "critiques folded back in" },
];

const DRAFT_LANES: { step: string; title: string; sub: string }[] = [
  {
    step: "position",
    title: "Negotiation position",
    sub: "doctrine + thesis + their off-market terms",
  },
  { step: "clauses", title: "Clause positions", sub: "standard positions assembled in code" },
  {
    step: "self_review",
    title: "Self review against the norms",
    sub: "a draft cannot ship off-market",
  },
  { step: "author", title: "Document authoring", sub: "fixed clause table, transcribed exactly" },
];

function laneState(step: TermSheetRunStep | undefined): "todo" | "live" | "done" | "failed" {
  if (!step) return "todo";
  if (step.status === "succeeded") return "done";
  if (step.status === "failed") return "failed";
  if (step.status === "running") return "live";
  return "todo";
}

function Elapsed({ since }: { since: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!since) return null;
  const secs = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const m = Math.floor(secs / 60);
  const s = String(secs % 60).padStart(2, "0");
  return (
    <span className="text-black/40 tabular-nums" style={monoFont}>
      {m}:{s}
    </span>
  );
}

export function TermsRunTimeline({ run }: { run: TermSheetRunInfo }) {
  const LANES =
    run.kind === "draft" ? DRAFT_LANES : run.kind === "playbook" ? PLAYBOOK_LANES : ANALYSIS_LANES;
  const byStep = new Map(run.steps.map((s) => [s.step, s]));
  const done = LANES.filter((l) => laneState(byStep.get(l.step)) === "done").length;
  const progress = Math.round((done / LANES.length) * 100);
  const failed = run.status === "failed";

  return (
    <div className="border border-black/25 border-dashed">
      <div className="flex items-center justify-between border-black/15 border-b px-5 py-3">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          {failed
            ? run.kind === "draft"
              ? "Drafting interrupted"
              : run.kind === "playbook"
                ? "Playbook interrupted"
                : "Analysis interrupted"
            : run.status === "succeeded"
              ? run.kind === "draft"
                ? "Draft complete"
                : run.kind === "playbook"
                  ? "Playbook ready"
                  : "Analysis complete"
              : run.kind === "draft"
                ? "Drafting the counter"
                : run.kind === "playbook"
                  ? "Preparing the playbook"
                  : "Reading the sheet"}
        </span>
        <span className="flex items-center gap-3 text-[11px]" style={monoFont}>
          <span className="text-black/40 tabular-nums">
            {done}/{LANES.length}
          </span>
          <Elapsed since={run.startedAt} />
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
        {LANES.map((lane) => {
          const step = byStep.get(lane.step);
          const state = laneState(step);
          return (
            <li
              key={lane.step}
              className="flex items-baseline gap-3 border-black/10 border-b px-5 py-2.5 last:border-b-0"
            >
              <span className="flex w-3 shrink-0 justify-center">
                {state === "live" ? (
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#00c758]" />
                ) : state === "done" ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-black" />
                ) : state === "failed" ? (
                  <span className="h-1.5 w-1.5 rounded-full border border-black bg-transparent" />
                ) : (
                  <span className="h-1.5 w-1.5 rounded-full border border-black/25 bg-transparent" />
                )}
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className={`text-sm ${state === "todo" ? "text-black/35" : "text-black"}`}>
                  {lane.title}
                </span>
                <span className="truncate text-[11px] text-black/40" style={monoFont}>
                  {step?.status === "failed" && step.error
                    ? step.error
                    : (step?.summary ?? lane.sub)}
                </span>
              </div>
            </li>
          );
        })}
      </ol>

      {failed && run.error ? (
        <div className="border-black/15 border-t px-5 py-3">
          <p className="text-black/60 text-sm">
            {run.error} The next sweep retries automatically; finished stages are kept.
          </p>
        </div>
      ) : null}
    </div>
  );
}
