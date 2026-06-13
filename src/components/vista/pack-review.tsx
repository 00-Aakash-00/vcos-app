"use client";

import { quarterLabel } from "@/lib/quarter/period";
import type { PackView } from "@/lib/quarter/queries";
import { CapitalAccountStatement } from "./capital-account-statement";
import { DiscrepancyCard } from "./discrepancy-card";
import { ExportPanel } from "./export-panel";
import { LetterEditor } from "./letter-editor";
import { PackNav, type PackNavEntry } from "./pack-nav";
import { PerformanceTable } from "./performance-table";
import { TearSheet } from "./tear-sheet";

// Resolved (tied out) discrepancies leave the canvas; open and acknowledged
// ones stay visible (acknowledged keeps a quiet, noted line).
const STILL_SHOWN = (s: PackView["discrepancies"][number]["status"]) =>
  s === "open" || s === "acknowledged";

export function PackReview({ pack }: { pack: PackView }) {
  const periodLabel = quarterLabel(pack.periodEnd);
  const failingChecks = pack.checks.filter((c) => !c.pass).length;
  const openCount = pack.discrepancies.filter((d) => d.status === "open").length;
  const shownDiscrepancies = pack.discrepancies.filter((d) => STILL_SHOWN(d.status));

  // The math ties when no computed check is failing; capital accounts share that
  // verdict (each LP statement reads off the same computed table).
  const mathTies: true | number = failingChecks === 0 ? true : failingChecks;
  // The whole quarter ties when the math holds and nothing is left open.
  const everythingTies = failingChecks === 0 && openCount === 0;

  const navEntries: PackNavEntry[] = [
    { id: "performance", label: "Performance", state: mathTies },
    {
      id: "capital-accounts",
      label: `Capital accounts (${pack.perLp.length})`,
      state: mathTies,
    },
    { id: "tear-sheets", label: `Tear sheets (${pack.tearSheets.length})`, state: null },
    { id: "the-letter", label: "The letter", state: true },
  ];

  return (
    <div className="clarity-fade-in px-4 py-6 md:px-6">
      {/* Verdict strip */}
      <div className="mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-dashed border-black/25 pb-6">
        <div className="flex items-center gap-2.5">
          {everythingTies ? (
            <>
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#00c758]" aria-hidden="true" />
              <span className="text-sm font-medium text-black">Every figure ties out.</span>
            </>
          ) : (
            <a
              href="#tie-out"
              className="text-sm font-medium text-black underline decoration-black/30 underline-offset-2 transition-colors hover:decoration-black"
            >
              {openCount > 0 ? `${openCount} need a look.` : `${failingChecks} need a look.`}
            </a>
          )}
        </div>
        <p
          className="text-right text-[11px] text-black/45 tabular-nums"
          style={{ fontFamily: "var(--font-mono)" }}
        >
          {pack.fundName} · {periodLabel}
        </p>
      </div>

      <div className="flex flex-col gap-8 lg:flex-row lg:gap-10">
        {/* Slim table of contents */}
        <aside className="lg:w-52 lg:shrink-0">
          <PackNav entries={navEntries} />
        </aside>

        {/* The document canvas */}
        <div className="mx-auto w-full max-w-3xl">
          <div className="flex flex-col gap-8">
            <section id="performance" className="scroll-mt-6">
              <PerformanceTable performance={pack.performance} audit={pack.audit} />
            </section>

            <section id="capital-accounts" className="scroll-mt-6">
              <div className="flex flex-col gap-3">
                {pack.perLp.map((lp) => (
                  <CapitalAccountStatement key={lp.name} lp={lp} />
                ))}
              </div>
            </section>

            {shownDiscrepancies.length > 0 ? (
              <section id="tie-out" className="scroll-mt-6">
                <div className="flex flex-col gap-3">
                  {shownDiscrepancies.map((d) => (
                    <DiscrepancyCard key={d.id} discrepancy={d} />
                  ))}
                </div>
              </section>
            ) : null}

            <section id="tear-sheets" className="scroll-mt-6">
              <div className="flex flex-col gap-3">
                {pack.tearSheets.map((sheet) => (
                  <TearSheet key={sheet.positionName} sheet={sheet} />
                ))}
              </div>
            </section>

            <section id="the-letter" className="scroll-mt-6">
              {pack.letter ? <LetterEditor runId={pack.runId} letter={pack.letter} /> : null}
            </section>

            <ExportPanel
              runId={pack.runId}
              fundName={pack.fundName}
              periodLabel={periodLabel}
              counts={{ lps: pack.perLp.length, tearSheets: pack.tearSheets.length }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
