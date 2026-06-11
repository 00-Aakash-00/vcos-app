"use client";

// The negotiation playbook: a reading surface, not a dashboard. Three
// priorities, the walk-away frame, give/get trades, quotable counter scripts
// per flagged clause, and archetype plays. Everything came through the
// strategize -> two-red-teams -> synthesize pipeline.

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { monoFont, serifFont } from "@/lib/brand-styles";
import { startPlaybookRun } from "@/lib/terms/actions";
import { clauseLabel } from "@/lib/terms/format";
import type { Playbook } from "@/lib/terms/playbook";
import type { TermSheetDetail } from "@/lib/terms/queries";
import type { ClauseKey } from "@/lib/terms/types";
import { TermsRunTimeline } from "./terms-run-timeline";

function playbookOf(detail: TermSheetDetail): Playbook | null {
  const run = detail.runs.find((r) => r.kind === "playbook" && r.status === "succeeded");
  const pb = (run?.report as { playbook?: Playbook } | null)?.playbook;
  return pb && Array.isArray(pb.threePriorities) ? pb : null;
}

export function PlaybookPanel({ detail }: { detail: TermSheetDetail }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const playbook = playbookOf(detail);
  const activeRun = detail.runs.find(
    (r) => r.kind === "playbook" && (r.status === "queued" || r.status === "running"),
  );
  const failedRun = !playbook
    ? detail.runs.find((r) => r.kind === "playbook" && r.status === "failed")
    : undefined;

  const run = () =>
    startTransition(async () => {
      const res = await startPlaybookRun(detail.id);
      if (res.ok) {
        toast.success("Preparing the playbook.");
        router.refresh();
      } else toast.error(res.error);
    });

  if (activeRun) return <TermsRunTimeline run={activeRun} />;

  if (!playbook) {
    return (
      <div className="flex flex-col items-start gap-3 border border-black/25 border-dashed px-6 py-8">
        <p className="max-w-prose text-black/60 text-sm">
          Walk into the negotiation prepared: the three terms worth real capital, the walk-away
          frame, the trades, and the exact thing to say when they defend each flagged clause.
          Drafted from the Venture Deals doctrine, then attacked by two independent red teams before
          you see it.
        </p>
        {failedRun?.error ? <p className="text-black/45 text-xs">{failedRun.error}</p> : null}
        <Button onClick={run} disabled={pending}>
          {pending ? "Starting" : "Prepare the playbook"}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="border border-black/25 border-dashed px-6 py-5">
        <h3 className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          The three priorities
        </h3>
        <ol className="mt-3 flex flex-col gap-3">
          {playbook.threePriorities.slice(0, 3).map((p, i) => (
            <li key={p.priority} className="flex gap-3">
              <span className="text-black/30 text-sm tabular-nums" style={monoFont}>
                {String(i + 1).padStart(2, "0")}
              </span>
              <div>
                <p className="font-medium text-black text-sm">{p.priority}</p>
                <p className="mt-0.5 text-[13px] text-black/60 leading-snug">{p.why}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="border border-black/25 border-dashed px-6 py-5">
        <h3 className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          The walk-away frame
        </h3>
        <p
          className="mt-2 max-w-prose font-semibold text-black text-lg italic leading-snug"
          style={serifFont}
        >
          {playbook.batna}
        </p>
      </section>

      {playbook.trades.length > 0 ? (
        <section className="border border-black/25 border-dashed">
          <h3
            className="border-black/15 border-b px-6 py-3 text-[10px] uppercase tracking-[0.25em] text-black/45"
            style={monoFont}
          >
            Give / get
          </h3>
          {playbook.trades.map((t) => (
            <div
              key={t.give}
              className="grid grid-cols-1 gap-2 border-black/10 border-b px-6 py-4 last:border-b-0 sm:grid-cols-2"
            >
              <div>
                <span
                  className="text-[9px] uppercase tracking-[0.2em] text-black/40"
                  style={monoFont}
                >
                  Give
                </span>
                <p className="text-black text-sm">{t.give}</p>
              </div>
              <div>
                <span
                  className="text-[9px] uppercase tracking-[0.2em] text-black/40"
                  style={monoFont}
                >
                  Get
                </span>
                <p className="text-black text-sm">{t.get}</p>
              </div>
              <p className="text-[12px] text-black/55 leading-snug sm:col-span-2">{t.why}</p>
            </div>
          ))}
        </section>
      ) : null}

      {playbook.counterScripts.length > 0 ? (
        <section className="border border-black/25 border-dashed">
          <h3
            className="border-black/15 border-b px-6 py-3 text-[10px] uppercase tracking-[0.25em] text-black/45"
            style={monoFont}
          >
            When they defend it
          </h3>
          {playbook.counterScripts.map((s) => (
            <div key={s.clauseKey} className="border-black/10 border-b px-6 py-4 last:border-b-0">
              <span
                className="text-[10px] uppercase tracking-[0.2em] text-black/45"
                style={monoFont}
              >
                {clauseLabel(s.clauseKey as ClauseKey)}
              </span>
              <p className="mt-1.5 text-[13px] text-black/55 leading-snug">
                They will say: {s.theirLikelyAsk}
              </p>
              <p className="mt-1.5 border-black/20 border-l-2 pl-3 text-black text-sm leading-snug">
                {s.ourResponse}
              </p>
            </div>
          ))}
        </section>
      ) : null}

      {playbook.archetypePlays.length > 0 ? (
        <section className="border border-black/25 border-dashed px-6 py-5">
          <h3 className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
            Read the room
          </h3>
          <div className="mt-3 flex flex-col gap-2">
            {playbook.archetypePlays.map((a) => (
              <p key={a.archetype} className="text-[13px] text-black/65 leading-snug">
                <span className="font-medium text-black">{a.archetype}:</span> {a.play}
              </p>
            ))}
          </div>
        </section>
      ) : null}

      <div>
        <Button variant="secondary" onClick={run} disabled={pending}>
          {pending ? "Starting" : "Rebuild the playbook"}
        </Button>
      </div>
    </div>
  );
}
