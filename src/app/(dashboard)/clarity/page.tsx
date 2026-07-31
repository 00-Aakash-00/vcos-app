import type { Metadata } from "next";
import { Suspense } from "react";
import { DiligenceList } from "@/components/clarity/diligence-list";
import { TableSkeleton } from "@/components/dashboard/skeletons";
import { getDiligenceDeals, getPortfolioDeals } from "@/lib/inbound/deals";

export const metadata: Metadata = {
  title: "Clarity",
  description: "Diligence on autopilot.",
};

export default function ClarityPage() {
  return (
    <Suspense fallback={<TableSkeleton />}>
      <ClarityContent />
    </Suspense>
  );
}

async function ClarityContent() {
  const [deals, portfolio] = await Promise.all([getDiligenceDeals(), getPortfolioDeals()]);
  return <DiligenceList deals={deals} portfolio={portfolio} />;
}
