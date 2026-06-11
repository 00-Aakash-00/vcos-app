"use client";

// Poll the RLS-scoped progress action while the sheet is processing or a run is
// active; stop when everything settles, restart if activity resumes (a re-run).
// 2.5s cadence (the DD progress rhythm).

import { useEffect, useState } from "react";
import { getTermSheetProgressAction } from "@/lib/terms/actions";
import type { TermSheetDetail } from "@/lib/terms/queries";

const POLL_MS = 2_500;

function isActive(detail: TermSheetDetail | null): boolean {
  if (!detail) return false;
  if (detail.status === "processing") return true;
  return detail.runs.some((r) => r.status === "queued" || r.status === "running");
}

export function useTermsProgress(initial: TermSheetDetail): TermSheetDetail {
  const [detail, setDetail] = useState(initial);
  const active = isActive(detail);

  // A router.refresh() after an action (re-run, playbook kick) delivers a fresh
  // server snapshot; adopt it so the poller sees the new run and wakes up.
  useEffect(() => {
    setDetail(initial);
  }, [initial]);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const next = await getTermSheetProgressAction(initial.id).catch(() => null);
      if (stopped) return;
      if (next) setDetail(next);
      // Keep ticking while this effect is alive; the `active` dep tears the
      // loop down once the refreshed detail settles.
      timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, initial.id]);

  return detail;
}
