import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { InvestmentView } from "@/components/clarity/investment/investment-view";
import { WorkspaceSkeleton } from "@/components/dashboard/skeletons";
import { getDdProgress } from "@/lib/clarity/dd/queries";
import { getGeneratedDocuments } from "@/lib/clarity/docgen/queries";
import { getClarityDocuments } from "@/lib/clarity/documents/queries";
import { getValuations } from "@/lib/clarity/valuation/queries";
import { getCompanyWiki } from "@/lib/clarity/wiki/queries";
import { getDiligenceDeal } from "@/lib/inbound/deals";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Investment · Clarity",
  description: "Due diligence workspace.",
};

export default function InvestmentPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <InvestmentContent params={params} />
    </Suspense>
  );
}

async function InvestmentContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const deal = await getDiligenceDeal(id);
  if (!deal) notFound();

  const supabase = await createClient();
  const [
    progress,
    documents,
    valuations,
    generatedDocs,
    wiki,
    { data: pulseCompany },
    { data: qcPosition },
  ] = await Promise.all([
    getDdProgress(id),
    getClarityDocuments(id, deal.messageId),
    getValuations(id),
    getGeneratedDocuments(id),
    getCompanyWiki(id),
    supabase.from("pulse_companies").select("id").eq("company_profile_id", id).maybeSingle(),
    supabase.from("qc_positions").select("id").eq("company_profile_id", id).maybeSingle(),
  ]);

  return (
    <InvestmentView
      deal={deal}
      progress={progress}
      documents={documents}
      valuations={valuations}
      generatedDocs={generatedDocs}
      wiki={wiki}
      pulseCompanyId={pulseCompany?.id ?? null}
      qcPositionId={qcPosition?.id ?? null}
    />
  );
}
