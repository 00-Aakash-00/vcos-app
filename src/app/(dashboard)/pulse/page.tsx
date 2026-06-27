import type { Metadata } from "next";
import { Suspense } from "react";
import { TableSkeleton } from "@/components/dashboard/skeletons";
import { PulseColdStart, PulseView } from "@/components/pulse/pulse-view";
import { getPulseOverview } from "@/lib/pulse/queries";

export const metadata: Metadata = {
  title: "Pulse",
  description: "Every founder update, on the record.",
};

export default function PulsePage() {
  return (
    <Suspense fallback={<TableSkeleton />}>
      <PulseContent />
    </Suspense>
  );
}

async function PulseContent() {
  const overview = await getPulseOverview();

  if (overview.companies.length === 0) {
    return <PulseColdStart updatesAddress={overview.updatesAddress} />;
  }

  return <PulseView overview={overview} />;
}
