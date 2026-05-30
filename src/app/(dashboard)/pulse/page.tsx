import { Wallet } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/dashboard/coming-soon";

export const metadata: Metadata = {
  title: "Pulse",
  description: "Fund admin, run by software.",
};

export default function PulsePage() {
  return (
    <ComingSoon
      product="Pulse"
      tagline="Fund admin, run by software."
      body="Capital calls, distributions, and K-1s, handled in an afternoon. Landing soon."
      icon={Wallet}
      figure="003"
    />
  );
}
