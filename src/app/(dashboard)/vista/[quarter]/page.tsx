import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { WorkspaceSkeleton } from "@/components/dashboard/skeletons";
import { AssembleBar } from "@/components/vista/assemble-bar";
import { MarksTable } from "@/components/vista/marks-table";
import { PackReview } from "@/components/vista/pack-review";
import { RunTimeline } from "@/components/vista/run-timeline";
import { StageRail } from "@/components/vista/stage-rail";
import { monoFont, serifFont } from "@/lib/brand-styles";
import { quarterLabel, slugToQuarterEnd } from "@/lib/quarter/period";
import { getLatestRun, getPack, getPositions, getVehicle } from "@/lib/quarter/queries";
import { getAssembleBlockers } from "@/lib/quarter/register-actions";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ quarter: string }>;
}): Promise<Metadata> {
  const { quarter } = await params;
  const periodEnd = slugToQuarterEnd(quarter);
  return { title: periodEnd ? quarterLabel(periodEnd) : "Vista" };
}

export default function QuarterPage({ params }: { params: Promise<{ quarter: string }> }) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <QuarterContent params={params} />
    </Suspense>
  );
}

async function QuarterContent({ params }: { params: Promise<{ quarter: string }> }) {
  const { quarter } = await params;
  const periodEnd = slugToQuarterEnd(quarter);
  if (!periodEnd) notFound();

  const vehicle = await getVehicle();
  if (!vehicle) redirect("/vista");

  const [positions, run, pack, blockerResult] = await Promise.all([
    getPositions(vehicle.id, periodEnd),
    getLatestRun(vehicle.id, periodEnd),
    getPack(vehicle.id, periodEnd),
    getAssembleBlockers(vehicle.id, periodEnd),
  ]);
  const blockers = blockerResult.ok ? blockerResult.data : [];

  // Stage logic: a finished pack means tie-out; a run that is active OR failed
  // but still due to auto-retry means assembly is under way (the timeline shows
  // the error and that the next sweep retries). A parked run (retries
  // exhausted) or a canceled run drops back to marks, where the assemble bar
  // lets the partner fix inputs and run a fresh assembly.
  const runActive =
    run &&
    (run.status === "queued" ||
      run.status === "running" ||
      (run.status === "failed" && !run.parked));
  const stage = pack ? "tie-out" : runActive ? "assemble" : "marks";

  return (
    <div className="clarity-fade-in flex min-h-[calc(100vh-4rem)] flex-col">
      <div className="flex-1 px-4 py-6 md:px-6">
        {/* Header */}
        <div className="mb-6 border-b border-dashed border-black/25 pb-6">
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
            <div>
              <p className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
                VCOS / Vista 004
              </p>
              <h1 className="mt-2 text-3xl font-medium tracking-tight text-black md:text-4xl">
                {quarterLabel(periodEnd)},{" "}
                <span className="font-semibold italic" style={serifFont}>
                  closing.
                </span>
              </h1>
            </div>
            <p className="text-right text-[11px] text-black/45 tabular-nums" style={monoFont}>
              {vehicle.name}
            </p>
          </div>
          <div className="mt-5">
            <StageRail current={stage} />
          </div>
        </div>

        {/* Stage body */}
        {stage === "tie-out" && pack ? (
          <PackReview pack={pack} />
        ) : stage === "assemble" && run ? (
          <RunTimeline run={run} qcFundId={vehicle.id} />
        ) : (
          <MarksTable qcFundId={vehicle.id} periodEnd={periodEnd} positions={positions} />
        )}
      </div>

      {/* The assemble footer pins beneath the marks stage only. */}
      {stage === "marks" ? (
        <AssembleBar qcFundId={vehicle.id} periodEnd={periodEnd} blockers={blockers} />
      ) : null}
    </div>
  );
}
