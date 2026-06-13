"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import type { DiscrepancyView } from "@/lib/quarter/queries";
import { resolveDiscrepancy } from "@/lib/quarter/register-actions";

const fmtUsd = (v: number) =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Items with no clean dollar delta to title (things the administrator carries
// that our math does not model, unmatched names, lines awaiting confirmation).
const NO_DELTA_LABELS: Record<string, string> = {
  equalization_interest_not_modeled: "equalization interest",
  fee_offset_not_modeled: "fee offset",
  lp_unmatched_statement_line: "unmatched account",
  lp_missing_from_statement: "not on the statement",
  statement_line_ungrounded: "line awaiting your confirmation",
};

// The plain-English note recorded against each resolution path.
const USED_ADMIN_NOTE = "used the administrator figure";

// A drafted question to the administrator, copied to the clipboard. The partner
// sends it from their own mail; VCOS never sends it.
function draftEmail(discrepancy: DiscrepancyView): string {
  const who = discrepancy.lpName ? `the ${discrepancy.lpName} account` : "an account";
  const lines = [
    `Subject: A figure to tie out. ${who}`,
    "",
    "Hi,",
    "",
    `One figure on ${who} reads apart from our books and I want to tie it out before the pack goes to the LPs.`,
    "",
    discrepancy.detail,
  ];
  if (
    discrepancy.computedUsd !== null &&
    discrepancy.statementUsd !== null &&
    discrepancy.deltaUsd !== null
  ) {
    lines.push(
      "",
      `Our figure: ${fmtUsd(discrepancy.computedUsd)}.`,
      `Your statement: ${fmtUsd(discrepancy.statementUsd)}.`,
      `That is ${fmtUsd(Math.abs(discrepancy.deltaUsd))} apart.`,
    );
  }
  lines.push(
    "",
    "Can you confirm which is right, or point me to what I am missing?",
    "",
    "Thanks.",
  );
  return lines.join("\n");
}

// A SHORT title; the full plain-English trace renders below as the detail, so
// the title must never repeat it. Null-delta items get a code-based label.
function title(discrepancy: DiscrepancyView): string {
  const who = discrepancy.lpName ?? "This account";
  if (discrepancy.deltaUsd === null) {
    const label = NO_DELTA_LABELS[discrepancy.code] ?? "needs a look";
    return discrepancy.lpName ? `${who}, ${label}` : label.charAt(0).toUpperCase() + label.slice(1);
  }
  return `${discrepancy.lpName ? `${who} account` : "This account"}, ${fmtUsd(Math.abs(discrepancy.deltaUsd))} apart`;
}

export function DiscrepancyCard({ discrepancy }: { discrepancy: DiscrepancyView }) {
  const router = useRouter();
  const [pending, setPending] = useState<"resolved" | "acknowledged" | null>(null);
  const busy = pending !== null;

  const noDelta = discrepancy.deltaUsd === null;
  const headline = title(discrepancy);

  async function resolve(resolution: "resolved" | "acknowledged", note: string) {
    if (busy) return;
    setPending(resolution);
    try {
      const result = await resolveDiscrepancy(discrepancy.id, resolution, note);
      if (result.ok) {
        toast(resolution === "resolved" ? "Tied out." : "Noted. Yours stands.");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(null);
    }
  }

  async function ask() {
    try {
      await navigator.clipboard.writeText(draftEmail(discrepancy));
      toast("Copied.");
    } catch {
      toast.error("Could not copy. Select the note instead.");
    }
  }

  // Resolved or acknowledged: collapse to a quiet line carrying the note.
  if (discrepancy.status !== "open") {
    return (
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border border-dashed border-black/15 px-5 py-3">
        <span className="text-[10px] uppercase tracking-[0.2em] text-black/40" style={monoFont}>
          {discrepancy.status === "resolved" ? "Tied out" : "Noted"}
        </span>
        <span className="text-sm text-black/55">{headline}</span>
        {discrepancy.resolutionNote ? (
          <span className="text-xs text-black/45">{discrepancy.resolutionNote}</span>
        ) : null}
      </div>
    );
  }

  return (
    <div className="border border-dashed border-black/25 px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        {noDelta ? (
          <h3 className="text-sm font-medium text-black">{headline}</h3>
        ) : (
          <h3 className="text-sm font-medium text-black">
            {discrepancy.lpName ? `${discrepancy.lpName} account` : "This account"},{" "}
            <span className="text-[#ffaa40] tabular-nums" style={monoFont}>
              {fmtUsd(Math.abs(discrepancy.deltaUsd as number))}
            </span>{" "}
            apart
          </h3>
        )}
        <span
          className="inline-flex h-5 items-center rounded-full bg-black px-2 text-[10px] text-white uppercase tracking-[0.15em]"
          style={monoFont}
        >
          Needs a look
        </span>
      </div>

      <p className="mt-2 max-w-prose text-[13px] leading-relaxed text-black/65">
        {discrepancy.detail}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => resolve("resolved", USED_ADMIN_NOTE)}
          className="inline-flex h-8 items-center rounded-md bg-black px-3 text-xs font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {pending === "resolved" ? "Tying out" : "Use the administrator figure"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            resolve("acknowledged", "kept ours; noted the administrator carries it apart")
          }
          className="inline-flex h-8 items-center rounded-md border border-black/25 bg-transparent px-3 text-xs font-medium text-black transition-[transform,background-color] hover:bg-black/5 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {pending === "acknowledged" ? "Noting" : "Keep ours and note it"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={ask}
          className="inline-flex h-8 items-center rounded-md px-2.5 text-xs font-medium text-black/55 transition-[transform,color,background-color] hover:bg-black/5 hover:text-black active:scale-[0.98] disabled:opacity-45"
        >
          Ask the administrator
        </button>
      </div>
    </div>
  );
}
