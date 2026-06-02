import type { Metadata } from "next";
import { InboundView } from "@/components/flow/inbound-view";
import { getInboundDeals } from "@/lib/inbound/deals";

export const metadata: Metadata = {
  title: "Flow",
  description: "Inbound pitches, scored and routed.",
};

export default async function FlowPage() {
  const deals = await getInboundDeals();
  return <InboundView deals={deals} />;
}
