"use client";

// "Draft the counter": issue a clean sheet back. Values come from the norms
// module's standard positions assembled in code; the two optional seeds let the
// partner reprice (check size + target ownership). The pure-TS self_review on
// the pipeline refuses to publish anything off-market.

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { monoFont } from "@/lib/brand-styles";
import { draftCounterTermSheet } from "@/lib/terms/actions";
import type { TermSheetDetail } from "@/lib/terms/queries";

function parseUsd(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, "").toLowerCase();
  if (!cleaned) return null;
  const mult = cleaned.endsWith("m") ? 1e6 : cleaned.endsWith("k") ? 1e3 : 1;
  const n = Number(cleaned.replace(/[mk]$/, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * mult) : null;
}

export function DraftPanel({ detail }: { detail: TermSheetDetail }) {
  const router = useRouter();
  const [check, setCheck] = useState("");
  const [ownership, setOwnership] = useState("");
  const [investor, setInvestor] = useState("");
  const [pending, startTransition] = useTransition();

  const submit = () =>
    startTransition(async () => {
      const ownershipPct = ownership ? Number(ownership) : null;
      if (
        ownership &&
        (!Number.isFinite(ownershipPct) || ownershipPct! <= 0 || ownershipPct! >= 100)
      ) {
        toast.error("Target ownership should be a percentage between 0 and 100.");
        return;
      }
      const res = await draftCounterTermSheet(detail.id, {
        checkSizeUsd: check ? parseUsd(check) : null,
        targetOwnershipPct: ownershipPct,
        investorName: investor || null,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Drafting the counter.");
      router.push(`/terms/${res.data.id}`);
    });

  return (
    <div className="flex flex-col gap-4 border border-black/25 border-dashed px-6 py-6">
      <p className="max-w-prose text-black/60 text-sm">
        Issue the clean version back: every position assembled from the Venture Deals standard (1x
        non-participating, broad-based weighted average, balanced board, no redemption), with
        rationale lines you can say out loud. A draft that fails its own benchmark cannot ship.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <TextField
          label="Your fund's name"
          value={investor}
          onChange={(e) => setInvestor(e.target.value)}
          placeholder="Optional"
        />
        <TextField
          label="Check size"
          value={check}
          onChange={(e) => setCheck(e.target.value)}
          placeholder="Keep theirs, or e.g. $1.5M"
        />
        <TextField
          label="Target ownership %"
          value={ownership}
          onChange={(e) => setOwnership(e.target.value)}
          placeholder="Optional, reprices the round"
        />
      </div>
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-black/35 uppercase tracking-[0.2em]" style={monoFont}>
          Positions set in code · benchmarked before publishing
        </span>
        <Button onClick={submit} disabled={pending}>
          {pending ? "Starting" : "Draft the counter"}
        </Button>
      </div>
    </div>
  );
}
