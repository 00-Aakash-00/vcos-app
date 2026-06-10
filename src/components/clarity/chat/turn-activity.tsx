"use client";

import { CheckCircle2, Loader2, TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { monoFont } from "@/lib/brand-styles";
import type { ChatActiveTurnView } from "@/lib/clarity/chat/schemas";
import { formatElapsed, stageLabel } from "./format";

// Same icon mapping as the diligence panel's StepStatus (copied: it is private
// to that panel, and 20 lines beat a cross-panel export).
function StepStatus({ status }: { status: string }) {
  if (status === "done")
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

// The generation-verification loop made visible: the planner's checklist with
// each investigation's live tool action. A one-step plan renders identically
// (the autonomy slider, not a special case).
export function TurnActivity({ turn }: { turn: ChatActiveTurnView }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const investigations = turn.plan?.investigations ?? [];
  const done = investigations.filter((i) => i.status === "done" || i.status === "failed").length;
  const pct = investigations.length ? Math.round((done / investigations.length) * 100) : 0;

  // Latest tool action per investigation, for the live sub-line.
  const lastTool = new Map<string, string>();
  for (const e of turn.activity) {
    if (e.kind === "tool" && e.investigation) lastTool.set(e.investigation, e.label);
  }

  return (
    <div className="my-4 border border-black/25 border-dashed p-4">
      <div
        className="flex items-center justify-between text-[10px] text-black/45 uppercase tracking-[0.2em]"
        style={monoFont}
      >
        <span className="inline-flex items-center gap-2">
          <Loader2 size={12} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
          {stageLabel(turn.activity)}
        </span>
        <span className="tabular-nums">
          {turn.startedAt ? formatElapsed(turn.startedAt, now) : ""}
          {investigations.length > 0 ? ` . ${pct}%` : ""}
        </span>
      </div>

      {investigations.length > 0 ? (
        <>
          {/* The drawer frame's single orange accent. */}
          <div className="mt-2 h-1 w-full overflow-hidden bg-black/10">
            <div
              className="h-full bg-brand-orange transition-[width] duration-500 ease-out"
              style={{ width: `${pct}%` }}
            />
          </div>
          <ul className="mt-3 border border-black/15 border-dashed">
            {investigations.map((inv) => (
              <li
                key={inv.title}
                className="flex items-center gap-3 border-black/15 border-b border-dashed px-4 py-3 last:border-b-0"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                  <StepStatus status={inv.status} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-black text-sm">{inv.title}</p>
                  {inv.status === "running" && lastTool.get(inv.title) ? (
                    <p
                      className="mt-0.5 truncate text-[10px] text-black/40 uppercase tracking-[0.15em]"
                      style={monoFont}
                    >
                      {lastTool.get(inv.title)}
                    </p>
                  ) : null}
                </div>
                <span
                  className="shrink-0 text-[10px] text-black/40 uppercase tracking-[0.2em]"
                  style={monoFont}
                >
                  {inv.status === "done" ? "done" : inv.status}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
