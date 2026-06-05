// Read layer for an investment's compiled company wiki (SSR client => RLS scoped).
// The wiki is written by the enrich/rebuild workers (service role); clients only read.

import { createClient } from "@/lib/supabase/server";

export interface CompanyWikiView {
  markdown: string | null;
  summary: string | null;
  status: string;
  updatedAt: string;
}

export async function getCompanyWiki(companyProfileId: string): Promise<CompanyWikiView | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("clarity_company_wiki")
    .select("markdown, summary, status, updated_at")
    .eq("company_profile_id", companyProfileId)
    .maybeSingle();
  if (!data) return null;
  return {
    markdown: data.markdown,
    summary: data.summary,
    status: data.status,
    updatedAt: data.updated_at,
  };
}
