import type { Metadata } from "next";
import { Suspense } from "react";
import { WorkspaceSkeleton } from "@/components/dashboard/skeletons";
import { QuarterBoard } from "@/components/vista/quarter-board";
import { VistaColdStart } from "@/components/vista/vista-cold-start";
import { latestCompletedQuarterEnd } from "@/lib/quarter/period";
import { getVehicle } from "@/lib/quarter/queries";

export const metadata: Metadata = {
  title: "Vista",
  description: "The quarter, closed. LPs included.",
};

export default function VistaPage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <VistaContent />
    </Suspense>
  );
}

async function VistaContent() {
  const vehicle = await getVehicle();

  if (!vehicle) {
    return <VistaColdStart />;
  }

  const today = new Date().toISOString().slice(0, 10);
  const currentQuarterEnd = latestCompletedQuarterEnd(today);

  return <QuarterBoard vehicle={vehicle} currentQuarterEnd={currentQuarterEnd} />;
}
