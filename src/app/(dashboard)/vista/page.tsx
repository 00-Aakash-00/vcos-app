import type { Metadata } from "next";
import { QuarterBoard } from "@/components/vista/quarter-board";
import { VistaColdStart } from "@/components/vista/vista-cold-start";
import { latestCompletedQuarterEnd } from "@/lib/quarter/period";
import { getVehicle } from "@/lib/quarter/queries";

export const metadata: Metadata = {
  title: "Vista",
  description: "The quarter, closed. LPs included.",
};

export default async function VistaPage() {
  const vehicle = await getVehicle();

  if (!vehicle) {
    return <VistaColdStart />;
  }

  const today = new Date().toISOString().slice(0, 10);
  const currentQuarterEnd = latestCompletedQuarterEnd(today);

  return <QuarterBoard vehicle={vehicle} currentQuarterEnd={currentQuarterEnd} />;
}
