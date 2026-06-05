"use client";

import { useCallback, useEffect, useState } from "react";
import { getDdProgressAction } from "@/lib/clarity/dd/actions";
import type { DdProgress } from "@/lib/clarity/dd/queries";

// Polls the DD run while it is queued/running so the screen shows live progress.
export function useDdProgress(companyProfileId: string, initial: DdProgress) {
  const [progress, setProgress] = useState<DdProgress>(initial);
  const active = progress.run?.status === "queued" || progress.run?.status === "running";

  const refresh = useCallback(async (): Promise<DdProgress> => {
    const p = await getDdProgressAction(companyProfileId);
    setProgress(p);
    return p;
  }, [companyProfileId]);

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => {
      void refresh();
    }, 2500);
    return () => clearInterval(t);
  }, [active, refresh]);

  return { progress, setProgress, refresh, active };
}
