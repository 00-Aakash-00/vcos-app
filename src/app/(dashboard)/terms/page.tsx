import type { Metadata } from "next";
import { TermsIndexView } from "@/components/terms/terms-index-view";
import { listTermSheets } from "@/lib/terms/queries";

export const metadata: Metadata = {
  title: "Terms",
  description: "From conviction to close.",
};

export default async function TermsPage() {
  const sheets = await listTermSheets();
  return <TermsIndexView sheets={sheets} />;
}
