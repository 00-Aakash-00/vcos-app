import type { Metadata } from "next";
import { Suspense } from "react";
import { TableSkeleton } from "@/components/dashboard/skeletons";
import { TermsIndexView } from "@/components/terms/terms-index-view";
import { listTermSheets } from "@/lib/terms/queries";

export const metadata: Metadata = {
  title: "Terms",
  description: "From conviction to close.",
};

export default function TermsPage() {
  return (
    <Suspense fallback={<TableSkeleton />}>
      <TermsContent />
    </Suspense>
  );
}

async function TermsContent() {
  const sheets = await listTermSheets();
  return <TermsIndexView sheets={sheets} />;
}
