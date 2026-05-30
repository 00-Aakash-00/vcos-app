import { Wrench } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/dashboard/coming-soon";

export const metadata: Metadata = {
  title: "Tools",
  description: "Fund admin utilities, consolidated.",
};

export default function ToolsPage() {
  return (
    <ComingSoon
      product="Tools"
      tagline="Fund admin utilities, consolidated."
      body="Memos, data rooms, and exports. The utility belt. Landing soon."
      icon={Wrench}
      figure="005"
    />
  );
}
