import type { Metadata } from "next";
import { Suspense } from "react";
import { WorkspaceSkeleton } from "@/components/dashboard/skeletons";
import { SetupWizard } from "@/components/vista/setup-wizard";
import { getActiveContext } from "@/lib/funds/context";
import { getPulseCompanies } from "@/lib/pulse/queries";
import { getDocuments, getFlows, getPositions, getRoster, getVehicle } from "@/lib/quarter/queries";

export const metadata: Metadata = {
  title: "Fund setup",
  description: "One sitting. Then the quarter runs on the record.",
};

export default function FundSetupPage() {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <FundSetupContent />
    </Suspense>
  );
}

async function FundSetupContent() {
  const [{ context }, vehicle] = await Promise.all([getActiveContext(), getVehicle()]);
  const scope: { kind: "personal" } | { kind: "fund"; fundId: string } =
    context.kind === "fund" ? { kind: "fund", fundId: context.fund.id } : { kind: "personal" };

  const [roster, flows, docs, positions, pulseCompanies] = vehicle
    ? await Promise.all([
        getRoster(vehicle.id),
        getFlows(vehicle.id),
        getDocuments(vehicle.id),
        getPositions(vehicle.id),
        getPulseCompanies(),
      ])
    : [[], [], [], [], []];

  return (
    // Keyed by scope: switching workspaces calls router.refresh(), which swaps
    // the props while React keeps the same component instance and therefore the
    // same form state. Without this key, Fund A's typed name, administrator and
    // GP entity survive the switch and can be saved onto Fund B's vehicle.
    <SetupWizard
      key={scope.kind === "fund" ? scope.fundId : "personal"}
      scope={scope}
      vehicle={vehicle}
      roster={roster}
      flows={flows}
      docs={docs}
      positions={positions}
      pulseCompanies={pulseCompanies}
    />
  );
}
