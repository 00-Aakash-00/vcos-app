"use client";

// Poll the open Vista run while it is queued/running so the screen stays live
// against the assemble orchestration; stop when the run settles. The server
// component owns the data, so the poll is a router.refresh() (a fresh server
// snapshot), not a client fetch. 2.5s cadence (the DD/Terms progress rhythm).
// Self-stops the moment `active` turns false; restarts if a re-run wakes it.

import { useRouter } from "next/navigation";
import { useEffect } from "react";

const POLL_MS = 2_500;

export function useVistaProgress(runId: string | null, active: boolean): void {
  const router = useRouter();

  useEffect(() => {
    if (!runId || !active) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (stopped) return;
      // A refresh re-runs the server component; when the run settles the caller
      // recomputes `active` as false and this effect tears the loop down.
      router.refresh();
      timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [runId, active, router]);
}
