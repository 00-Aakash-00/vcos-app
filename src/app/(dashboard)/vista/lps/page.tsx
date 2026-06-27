import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { WorkspaceSkeleton } from "@/components/dashboard/skeletons";
import { LpRosterEditor } from "@/components/vista/lp-roster-editor";
import { monoFont, serifFont } from "@/lib/brand-styles";
import { getRoster, getVehicle } from "@/lib/quarter/queries";

export const metadata: Metadata = {
  title: "LPs · Vista",
  description: "The LP roster, current.",
};

export default function VistaLpsPage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <VistaLpsContent />
    </Suspense>
  );
}

async function VistaLpsContent() {
  const vehicle = await getVehicle();
  if (!vehicle) redirect("/vista");

  const roster = await getRoster(vehicle.id);

  return (
    <div className="clarity-fade-in px-4 py-6 md:px-6">
      <div className="mb-8 border-black/25 border-b border-dashed pb-6">
        <p className="text-[10px] text-black/45 uppercase tracking-[0.25em]" style={monoFont}>
          VCOS / Vista. LPs
        </p>
        <h1 className="mt-2 font-medium text-3xl text-black tracking-tight md:text-4xl">
          The accounts,{" "}
          <span className="font-semibold italic" style={serifFont}>
            current.
          </span>
        </h1>
        <p className="mt-2 text-black/50 text-xs" style={monoFont}>
          {vehicle.name}
        </p>
      </div>

      <LpRosterEditor qcFundId={vehicle.id} roster={roster} />
    </div>
  );
}
