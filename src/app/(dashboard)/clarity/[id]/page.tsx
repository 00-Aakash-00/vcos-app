import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InvestmentView } from "@/components/clarity/investment/investment-view";
import { getDdProgress } from "@/lib/clarity/dd/queries";
import { getGeneratedDocuments } from "@/lib/clarity/docgen/queries";
import { getClarityDocuments } from "@/lib/clarity/documents/queries";
import { getValuations } from "@/lib/clarity/valuation/queries";
import { getCompanyWiki } from "@/lib/clarity/wiki/queries";
import { getDiligenceDeal } from "@/lib/inbound/deals";

export const metadata: Metadata = {
  title: "Investment · Clarity",
  description: "Due diligence workspace.",
};

export default async function InvestmentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const deal = await getDiligenceDeal(id);
  if (!deal) notFound();

  const [progress, documents, valuations, generatedDocs, wiki] = await Promise.all([
    getDdProgress(id),
    getClarityDocuments(id, deal.messageId),
    getValuations(id),
    getGeneratedDocuments(id),
    getCompanyWiki(id),
  ]);

  return (
    <InvestmentView
      deal={deal}
      progress={progress}
      documents={documents}
      valuations={valuations}
      generatedDocs={generatedDocs}
      wiki={wiki}
    />
  );
}
