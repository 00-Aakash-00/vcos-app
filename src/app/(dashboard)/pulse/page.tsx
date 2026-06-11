import type { Metadata } from "next";
import { PulseColdStart, PulseView } from "@/components/pulse/pulse-view";
import { getPulseOverview } from "@/lib/pulse/queries";

export const metadata: Metadata = {
  title: "Pulse",
  description: "Every founder update, on the record.",
};

export default async function PulsePage() {
  const overview = await getPulseOverview();

  if (overview.companies.length === 0) {
    return <PulseColdStart updatesAddress={overview.updatesAddress} />;
  }

  return <PulseView overview={overview} />;
}
