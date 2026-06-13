"use client";

import { Check } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { monoFont } from "@/lib/brand-styles";
import { exportPack } from "@/lib/quarter/register-actions";

interface ExportPanelProps {
  runId: string;
  fundName: string;
  periodLabel: string;
  counts: { lps: number; tearSheets: number };
}

// The pack export. VCOS builds the .docx and hands back a download; it never
// emails the LPs. The partner sends it from their own mail when ready.
export function ExportPanel({ runId, fundName, periodLabel, counts }: ExportPanelProps) {
  const [pending, setPending] = useState(false);

  const checklist = [
    "Performance table",
    `Capital-account statements (${counts.lps})`,
    `Tear sheets (${counts.tearSheets})`,
    "The letter",
  ];

  async function exportNow() {
    if (pending) return;
    setPending(true);
    try {
      const result = await exportPack(runId);
      if (result.ok) {
        window.open(result.data, "_blank", "noopener,noreferrer");
        toast("Your pack is downloading.");
      } else {
        toast.error(result.error);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="border border-dashed border-black/25">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-dashed border-black/15 px-5 py-3">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          Export the pack
        </span>
        <span className="text-[10px] text-black/45 tabular-nums" style={monoFont}>
          {fundName} · {periodLabel}
        </span>
      </header>

      <div className="px-5 py-4">
        <ul className="flex flex-col gap-2">
          {checklist.map((item) => (
            <li key={item} className="flex items-center gap-2 text-sm text-black/70">
              <Check
                size={14}
                strokeWidth={1.5}
                aria-hidden="true"
                className="shrink-0 text-black/45"
              />
              {item}
            </li>
          ))}
        </ul>

        <button
          type="button"
          disabled={pending}
          onClick={exportNow}
          className="mt-4 inline-flex h-11 items-center justify-center rounded-md bg-black px-5 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
        >
          {pending ? "Building the pack" : "Export the pack (.docx)"}
        </button>

        <p className="mt-4 border-t border-dashed border-black/10 pt-3 text-[11px] leading-snug text-black/45">
          VCOS never emails your LPs. Send it from your own email when you are ready.
        </p>
      </div>
    </section>
  );
}
