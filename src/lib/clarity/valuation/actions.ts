"use server";

import { revalidatePath } from "next/cache";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { getMethod, missingInputs, toTemplateInputs } from "./methods";
import { runValuation } from "./run";

export type ValuationResult =
  | { ok: true; data: { id: string; outputs: Record<string, unknown> } }
  | { ok: false; error: string; missing?: string[] };

// Run a valuation method for an investment and persist it. Authorization mirrors
// startDdRun (owner or fund member+); valuations are service-role writes. The UI
// sends friendly string values; toTemplateInputs assembles the template shapes.
export async function runValuationAction(
  companyProfileId: string,
  methodKey: string,
  rawValues: Record<string, string>,
): Promise<ValuationResult> {
  const method = getMethod(methodKey);
  if (!method) return { ok: false, error: "Unknown valuation method." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Please sign in." };
  // Server Actions resolve by action ID, not by URL, so the proxy's email gate
  // never runs for them. Every entry point re-checks the claim itself.
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  const { data: profile } = await supabase
    .from("company_profiles")
    .select("id, user_id, fund_id, stage")
    .eq("id", companyProfileId)
    .maybeSingle();
  if (!profile) return { ok: false, error: "Investment not found." };

  let allowed = profile.user_id === user.id;
  if (!allowed && profile.fund_id) {
    const { data: m } = await supabase
      .from("fund_members")
      .select("role")
      .eq("fund_id", profile.fund_id)
      .eq("user_id", user.id)
      .maybeSingle();
    allowed = m?.role === "member" || m?.role === "admin";
  }
  if (!allowed) return { ok: false, error: "You do not have permission to run valuations here." };

  const missing = missingInputs(method, rawValues);
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Enter these to run ${method.label}: ${missing.map((m) => m.label).join(", ")}`,
      missing: missing.map((m) => m.key),
    };
  }
  const inputs = toTemplateInputs(methodKey, rawValues);

  let outputs: Record<string, unknown>;
  try {
    outputs = await runValuation(methodKey, inputs);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The calculation failed." };
  }

  const svc = createServiceClient();
  const { data: row } = await svc
    .from("valuations")
    .insert({
      company_profile_id: companyProfileId,
      method: methodKey,
      stage: profile.stage,
      inputs: inputs as Json,
      outputs: outputs as Json,
      created_by: user.id,
    })
    .select("id")
    .maybeSingle();

  revalidatePath(`/clarity/${companyProfileId}`);
  return { ok: true, data: { id: row?.id ?? "", outputs } };
}
