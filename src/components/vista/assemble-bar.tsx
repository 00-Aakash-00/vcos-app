"use client";

// The pinned assemble footer. While pre-flight blockers stand, the action is
// disabled and each blocker reads in plain English. Clear, one black primary
// kicks the run; the orchestrator's gate re-checks at claim time, so a late
// blocker comes back here rather than starting a doomed run.

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import type { AssembleBlocker } from "@/lib/quarter/orchestrate";
import { assembleQuarter } from "@/lib/quarter/register-actions";

export function AssembleBar({
  qcFundId,
  periodEnd,
  blockers: initialBlockers,
}: {
  qcFundId: string;
  periodEnd: string;
  blockers: AssembleBlocker[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  // Only the result of an assemble ATTEMPT lives here. Seeding state from the
  // prop instead (useState(initialBlockers)) pinned the first render's value for
  // the life of the component: recording the last mark revalidated the route and
  // refreshed the prop, and this bar went on insisting "8 position(s) have no
  // mark for this quarter" with assembly disabled until a full page reload.
  const [attempt, setAttempt] = useState<AssembleBlocker[] | null>(null);
  const blockers = attempt ?? initialBlockers;

  const clear = blockers.length === 0;

  async function assemble() {
    if (pending || !clear) return;
    setPending(true);
    try {
      const result = await assembleQuarter(qcFundId, periodEnd);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      if (result.data.blockers.length > 0) {
        setAttempt(result.data.blockers);
        toast.error("A few things still need a look before assembly.");
        return;
      }
      setAttempt(null); // hand authority back to the server's view
      toast("Assembling the quarter.");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="sticky bottom-0 z-10 border-t border-dashed border-black/25 bg-background px-4 py-4 md:px-6">
      {clear ? (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <p className="text-[11px] leading-snug text-black/55" style={monoFont}>
            About four minutes. Every number is computed in code; every claim is cited.
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={assemble}
            className="inline-flex h-11 shrink-0 items-center justify-center rounded-md bg-black px-5 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {pending ? "Assembling" : "Assemble the quarter"}
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
            A few things to settle first
          </p>
          <ul className="flex flex-col gap-1">
            {blockers.map((b) => (
              <li
                key={b.code}
                className="flex items-baseline gap-2 text-[12px] text-black/65"
                style={monoFont}
              >
                <span aria-hidden="true" className="text-black/30">
                  ·
                </span>
                {b.message}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
