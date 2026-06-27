import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { WorkspaceSkeleton } from "@/components/dashboard/skeletons";
import { TermSheetView } from "@/components/terms/term-sheet-view";
import { getTermSheetDetail } from "@/lib/terms/queries";

export const metadata: Metadata = {
  title: "Term sheet",
  description: "Clause-by-clause analysis against Venture Deals norms.",
};

export default function TermSheetPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <TermSheetContent params={params} />
    </Suspense>
  );
}

async function TermSheetContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const detail = await getTermSheetDetail(id);
  if (!detail) notFound();
  return <TermSheetView initial={detail} />;
}
