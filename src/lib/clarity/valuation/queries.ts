// Read layer for stored valuations (SSR client => RLS scoped).

import { createClient } from "@/lib/supabase/server";

export interface ValuationView {
  id: string;
  method: string;
  stage: string | null;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  createdAt: string;
}

export async function getValuations(companyProfileId: string): Promise<ValuationView[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("valuations")
    .select("id, method, stage, inputs, outputs, created_at")
    .eq("company_profile_id", companyProfileId)
    .order("created_at", { ascending: false });
  return (data ?? []).map((v) => ({
    id: v.id,
    method: v.method,
    stage: v.stage,
    inputs: (v.inputs ?? {}) as Record<string, unknown>,
    outputs: (v.outputs ?? {}) as Record<string, unknown>,
    createdAt: v.created_at,
  }));
}
