// Read layer for generated documents (SSR client => RLS scoped).

import { createClient } from "@/lib/supabase/server";

export interface GeneratedDocView {
  id: string;
  kind: string;
  title: string | null;
  status: "generating" | "ready" | "failed";
  version: number;
  error: string | null;
  createdAt: string;
}

export async function getGeneratedDocuments(companyProfileId: string): Promise<GeneratedDocView[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("generated_documents")
    .select("id, kind, title, status, version, error, created_at")
    .eq("company_profile_id", companyProfileId)
    .order("created_at", { ascending: false });
  return (data ?? []).map((d) => ({
    id: d.id,
    kind: d.kind,
    title: d.title,
    status: d.status as GeneratedDocView["status"],
    version: d.version,
    error: d.error,
    createdAt: d.created_at,
  }));
}
