import type { Metadata } from "next";
import { Suspense } from "react";
import { DiligenceList } from "@/components/clarity/diligence-list";
import { TableSkeleton } from "@/components/dashboard/skeletons";
import { getDiligenceDeals } from "@/lib/inbound/deals";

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
  const deals = await getDiligenceDeals();
  return <DiligenceList deals={deals} />;
}
