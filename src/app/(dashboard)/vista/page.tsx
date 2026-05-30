import { LayoutDashboard } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/dashboard/coming-soon";

export const metadata: Metadata = {
  title: "Vista",
  description: "One dashboard. LPs included.",
};

export default function VistaPage() {
  return (
    <ComingSoon
      product="Vista"
      tagline="One dashboard. LPs included."
      body="Every position and metric, with LP reports in one click. Landing soon."
      icon={LayoutDashboard}
      figure="004"
    />
  );
}
