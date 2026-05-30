import type { Metadata } from "next";
import { FlowView } from "@/components/flow/flow-view";
import { DEALS } from "@/lib/mock/deals";

export const metadata: Metadata = {
  title: "Flow",
  description: "Inbound pitches, scored and routed.",
};

export default function FlowPage() {
  return <FlowView deals={DEALS} />;
}
