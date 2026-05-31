"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ThesisRecord } from "@/lib/thesis/types";
import { type SurveyOutcome, ThesisSurveyModal } from "./thesis-survey-modal";

interface FundRef {
  id: string;
  name: string;
}

// Mounted once in the dashboard layout. Decides when to surface the thesis
// survey: a fund survey when ?onboard_fund=<id> is present (set right after a
// fund is created), otherwise the one-time personal survey for a brand-new
// account that has never started it.
export function OnboardingController({
  personalThesis,
  funds,
}: {
  personalThesis: ThesisRecord | null;
  funds: FundRef[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const fundParam = searchParams.get("onboard_fund");

  const [fundOnboard, setFundOnboard] = useState<FundRef | null>(null);
  const [personalOpen, setPersonalOpen] = useState(false);
  const handledPersonal = useRef(false);

  useEffect(() => {
    if (fundParam) {
      const match = funds.find((f) => f.id === fundParam);
      setFundOnboard(match ?? { id: fundParam, name: "New fund" });
      setPersonalOpen(false);
      return;
    }
    setFundOnboard(null);
    // Auto-open the personal survey once if it was never started.
    if (!handledPersonal.current && personalThesis === null) {
      handledPersonal.current = true;
      setPersonalOpen(true);
    }
  }, [fundParam, funds, personalThesis]);

  function clearFundParam() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("onboard_fund");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }

  function closeFund(_outcome: SurveyOutcome) {
    setFundOnboard(null);
    clearFundParam();
    router.refresh();
  }

  function closePersonal(_outcome: SurveyOutcome) {
    setPersonalOpen(false);
    router.refresh();
  }

  return (
    <>
      <ThesisSurveyModal
        open={fundOnboard !== null}
        scope="fund"
        fundId={fundOnboard?.id}
        fundName={fundOnboard?.name}
        personalPrefill={personalThesis}
        onClose={closeFund}
      />
      <ThesisSurveyModal open={personalOpen} scope="personal" onClose={closePersonal} />
    </>
  );
}
