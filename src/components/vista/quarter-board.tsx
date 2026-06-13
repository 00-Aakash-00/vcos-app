import Link from "next/link";
import { Fragment } from "react";
import { monoFont, serifFont } from "@/lib/brand-styles";
import { quarterEndToSlug, quarterLabel } from "@/lib/quarter/period";
import type { VehicleOverview } from "@/lib/quarter/queries";

const fmtUsd = (v: number) =>
  `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// The close pipeline, left to right. No quarter is open yet, so every stage
// sits quiet; the current stage takes the single orange underline once one is.
const STAGES = ["Marks", "Assemble", "Tie-out", "Letter", "Sent"];

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
      {children}
    </p>
  );
}

// One setup readout: mono value, quiet label, and a way back to setup when
// the count is still zero.
function Stat({ value, label, incomplete }: { value: string; label: string; incomplete: boolean }) {
  return (
    <div>
      <p className="text-xl text-black tabular-nums md:text-2xl" style={monoFont}>
        {value}
      </p>
      <p className="mt-1 text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
        {label}
      </p>
      {incomplete ? (
        <Link
          href="/vista/setup"
          className="mt-1.5 inline-block text-xs font-medium text-black underline underline-offset-2 transition-colors hover:text-black/60"
        >
          Finish setup
        </Link>
      ) : null}
    </div>
  );
}

// The /vista board once a fund exists: pipeline state up top, standing
// records below. Closed quarters join in between once the schema has them.
export function QuarterBoard({
  vehicle,
  currentQuarterEnd,
}: {
  vehicle: VehicleOverview;
  currentQuarterEnd?: string;
}) {
  const { lpCount, committedUsd, flowCount, termsConfirmed, termsProposed } = vehicle;
  const setupComplete = lpCount > 0 && committedUsd > 0 && flowCount > 0 && termsConfirmed > 0;

  return (
    <div className="clarity-fade-in px-4 py-6 md:px-6">
      {/* Header */}
      <div className="mb-8 flex flex-wrap items-start justify-between gap-x-6 gap-y-4 border-b border-dashed border-black/25 pb-6">
        <div>
          <SectionLabel>VCOS / Vista 004</SectionLabel>
          <h1 className="mt-2 text-3xl font-medium tracking-tight text-black md:text-4xl">
            The quarter,{" "}
            <span className="font-semibold italic" style={serifFont}>
              closed.
            </span>
          </h1>
        </div>
        <p className="text-right text-[11px] text-black/45 tabular-nums" style={monoFont}>
          {vehicle.name}
          {vehicle.vintageYear ? ` · Vintage ${vehicle.vintageYear}` : ""}
        </p>
      </div>

      {/* Zone a: the open quarter */}
      <section className="mb-10">
        <div className="mb-3">
          <SectionLabel>This quarter</SectionLabel>
        </div>
        <div className="border border-dashed border-black/25 p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              {STAGES.map((stage, i) => (
                <Fragment key={stage}>
                  {i > 0 ? (
                    <span aria-hidden="true" className="text-[11px] text-black/30" style={monoFont}>
                      ·
                    </span>
                  ) : null}
                  <span
                    className="text-[11px] uppercase tracking-[0.25em] text-black/30"
                    style={monoFont}
                  >
                    {stage}
                  </span>
                </Fragment>
              ))}
            </div>
            <p className="text-[10px] text-black/45" style={monoFont}>
              {currentQuarterEnd
                ? "Ready when you are."
                : setupComplete
                  ? "Ready when you are."
                  : "The first close opens when setup is complete."}
            </p>
          </div>

          {currentQuarterEnd ? (
            <div className="mt-6">
              <Link
                href={`/vista/${quarterEndToSlug(currentQuarterEnd)}`}
                className="inline-flex h-11 items-center justify-center rounded-md bg-black px-5 text-sm font-medium text-white transition-[transform,background-color] hover:bg-black/85 active:scale-[0.98]"
              >
                Open {quarterLabel(currentQuarterEnd)}
              </Link>
            </div>
          ) : null}

          <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-6 md:grid-cols-4">
            <Stat value={String(lpCount)} label="LPs" incomplete={lpCount === 0} />
            <Stat value={fmtUsd(committedUsd)} label="Committed" incomplete={committedUsd === 0} />
            <Stat
              value={String(flowCount)}
              label="Cash flows on record"
              incomplete={flowCount === 0}
            />
            <Stat
              value={`${termsConfirmed} of ${termsConfirmed + termsProposed}`}
              label="Terms confirmed"
              incomplete={termsConfirmed === 0}
            />
          </div>
        </div>
      </section>

      {/* Zone c: standing records */}
      <section>
        <div className="mb-3">
          <SectionLabel>Standing records</SectionLabel>
        </div>
        <div className="flex flex-col gap-2">
          <Link
            href="/vista/register"
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border border-dashed border-black/25 px-4 py-3 transition-[transform,background-color] hover:bg-black/[0.03] active:scale-[0.98]"
          >
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-sm font-medium text-black">Fund Terms Register</span>
              <span className="text-[11px] text-black/50 tabular-nums" style={monoFont}>
                {termsConfirmed} terms confirmed
              </span>
            </div>
            {termsProposed > 0 ? (
              <span
                className="inline-flex h-5 shrink-0 items-center rounded-full bg-black px-2 text-[10px] text-white uppercase tracking-[0.15em] tabular-nums"
                style={monoFont}
              >
                {termsProposed} need your confirmation
              </span>
            ) : null}
          </Link>
          <Link
            href="/vista/lps"
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border border-dashed border-black/25 px-4 py-3 transition-[transform,background-color] hover:bg-black/[0.03] active:scale-[0.98]"
          >
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-sm font-medium text-black">LPs</span>
              <span className="text-[11px] text-black/50 tabular-nums" style={monoFont}>
                {lpCount} accounts
              </span>
            </div>
          </Link>
        </div>
      </section>
    </div>
  );
}
