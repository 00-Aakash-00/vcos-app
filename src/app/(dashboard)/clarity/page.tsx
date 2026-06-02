import type { Metadata } from "next";
import { DiligenceList } from "@/components/clarity/diligence-list";
import { getDiligenceDeals } from "@/lib/inbound/deals";

export const metadata: Metadata = {
  title: "Clarity",
  description: "Diligence on autopilot.",
};

export default async function ClarityPage() {
  const deals = await getDiligenceDeals();
  return <DiligenceList deals={deals} />;
}
