import { ScanSearch } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/dashboard/coming-soon";

export const metadata: Metadata = {
  title: "Clarity",
  description: "Diligence on autopilot.",
};

export default function ClarityPage() {
  return (
    <ComingSoon
      product="Clarity"
      tagline="Diligence on autopilot."
      body="Founder, market, and financial signals pulled from every deck and data room. Landing soon."
      icon={ScanSearch}
      figure="002"
    />
  );
}
