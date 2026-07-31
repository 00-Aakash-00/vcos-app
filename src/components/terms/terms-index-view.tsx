"use client";

// The Terms index: editorial header, intake, then the sheet ledger. Dense mono
// rows, dashed frames, severity counts as ink. Empty state reads like a fig.
// caption, not an apology.

import Link from "next/link";
import { formatReceived } from "@/components/flow/inbound-format";
import { monoFont, serifFont } from "@/lib/brand-styles";
import type { TermSheetListItem } from "@/lib/terms/queries";
import { TermSheetIntake } from "./term-sheet-intake";

function sheetStatusLine(sheet: TermSheetListItem): string {
  if (sheet.status === "processing") return "Reading";
  if (sheet.status === "failed") return "Failed";
  const flags = sheet.summary?.flags;
  if (!flags) return "Ready";
  if (flags.red_flag > 0) return `${flags.red_flag} red flag${flags.red_flag === 1 ? "" : "s"}`;
  if (flags.caution > 0) return `${flags.caution} to negotiate`;
  return "Clean";
}

// The analysis already resolves who the sheet is for; the detail header renders
// it as "Rightmodeler, Inc. from Foundry Model Ventures. Series Seed Preferred".
// The index was showing the uploaded FILENAME instead, so a partner's ledger of
// sheets read "term-sheet" with no company on it. Prefer the parsed company and
// carry the round alongside the source.
function sheetTitle(sheet: TermSheetListItem): string {
  const meta = (sheet.summary?.meta ?? null) as Record<string, unknown> | null;
  const company = typeof meta?.companyName === "string" ? meta.companyName.trim() : "";
  return company || sheet.title || "Untitled term sheet";
}

function sheetSeries(sheet: TermSheetListItem): string | null {
  const meta = (sheet.summary?.meta ?? null) as Record<string, unknown> | null;
  const series = typeof meta?.seriesLabel === "string" ? meta.seriesLabel.trim() : "";
  return series || null;
}

const SOURCE_LABEL: Record<string, string> = {
  upload: "Uploaded",
  paste: "Pasted",
  data_room: "From data room",
  drafted: "Drafted",
};

export function TermsIndexView({ sheets }: { sheets: TermSheetListItem[] }) {
  return (
    <div className="vcos-rise mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-8 pb-20 md:px-6">
      <header className="flex flex-col gap-2">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/40" style={monoFont}>
          fig. 005 · Terms
        </span>
        <h1 className="font-medium text-4xl text-black tracking-tighter md:text-5xl">
          Every clause, read{" "}
          <span className="font-semibold italic" style={serifFont}>
            before you sign.
          </span>
        </h1>
        <p className="max-w-prose text-black/60 text-sm md:text-base">
          Drop a term sheet and get a clause-by-clause briefing against Venture Deals market norms:
          verbatim evidence, deterministic flags, plain English.
        </p>
      </header>

      <TermSheetIntake />

      <section aria-label="Term sheets">
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
            Sheets
          </h2>
          <span className="text-[10px] text-black/35 tabular-nums" style={monoFont}>
            {sheets.length} total
          </span>
        </div>

        {sheets.length === 0 ? (
          <div className="border border-black/25 border-dashed px-6 py-10 text-center">
            <p className="text-black/45 text-sm">
              Nothing analyzed yet. The first sheet you drop lands here.
            </p>
          </div>
        ) : (
          <ul className="border border-black/25 border-dashed">
            {sheets.map((sheet) => (
              <li key={sheet.id} className="border-black/15 border-b last:border-b-0">
                <Link
                  href={`/terms/${sheet.id}`}
                  className="flex items-center gap-4 px-5 py-3 transition-colors hover:bg-black/[0.025]"
                >
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium text-black text-sm">
                      {sheetTitle(sheet)}
                    </span>
                    <span className="text-[11px] text-black/40" style={monoFont}>
                      {sheetSeries(sheet) ? `${sheetSeries(sheet)} · ` : ""}
                      {SOURCE_LABEL[sheet.source] ?? sheet.source}
                      {sheet.injectionDetected ? " · embedded instructions" : ""}
                    </span>
                  </div>
                  {sheet.status === "processing" ? (
                    <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[#00c758]" />
                  ) : null}
                  <span
                    className="shrink-0 text-[11px] text-black/55 uppercase tracking-[0.15em]"
                    style={monoFont}
                  >
                    {sheetStatusLine(sheet)}
                  </span>
                  <span
                    className="w-14 shrink-0 whitespace-nowrap text-right text-[11px] text-black/35 tabular-nums"
                    style={monoFont}
                  >
                    {formatReceived(sheet.createdAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
