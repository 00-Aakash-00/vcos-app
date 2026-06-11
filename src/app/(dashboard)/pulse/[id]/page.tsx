import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CompanyView } from "@/components/pulse/company-view";
import { getPulseCompanyWorkspace } from "@/lib/pulse/queries";

export const metadata: Metadata = {
  title: "Pulse",
  description: "Portfolio company workspace.",
};

export default async function PulseCompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const workspace = await getPulseCompanyWorkspace(id);
  if (!workspace) notFound();

  return <CompanyView workspace={workspace} />;
}
