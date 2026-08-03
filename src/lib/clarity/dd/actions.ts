"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { DD_MODEL } from "@/lib/ai/sdk";
import { requireVerified } from "@/lib/auth/queries";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { ingestCompanySite } from "./ingest-site";
import { runDueDiligence } from "./orchestrate";
import { type DdProgress, getDdProgress } from "./queries";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

// Start (or resume) a due-diligence run for an investment. Authorization is
// enforced here because the dd_runs table has no client write policy (service-role
// writes only): the caller must own the personal investment or be a fund member+.
// The run is kicked immediately via after(); the cron is the safety-net.
export async function startDdRun(
  companyProfileId: string,
): Promise<ActionResult<{ runId: string }>> {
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

  // RLS-scoped read confirms the investment is visible to the caller.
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
  if (!allowed) return { ok: false, error: "You do not have permission to run diligence here." };

  const svc = createServiceClient();

  // Already running? Return the in-flight run (the UI resumes polling it).
  const { data: active } = await svc
    .from("dd_runs")
    .select("id")
    .eq("company_profile_id", companyProfileId)
    .in("status", ["queued", "running"])
    .maybeSingle();
  if (active) return { ok: true, data: { runId: active.id } };

  const { data: run, error } = await svc
    .from("dd_runs")
    .insert({
      company_profile_id: companyProfileId,
      status: "queued",
      stage: profile.stage,
      model: DD_MODEL,
      created_by: user.id,
    })
    .select("id")
    .maybeSingle();
  if (error || !run) return { ok: false, error: error?.message ?? "Could not start the run." };

  after(() => runDueDiligence(run.id).catch((e) => console.error("[dd] run failed:", e)));
  // Crawl the company's own website into the data room, off the critical path (never
  // blocks the run). Idempotent; the cron backstop re-tries if this after() is dropped.
  after(() =>
    ingestCompanySite(companyProfileId).catch((e) => console.error("[dd] site ingest failed:", e)),
  );
  revalidatePath(`/clarity/${companyProfileId}`);
  return { ok: true, data: { runId: run.id } };
}

// Polling endpoint for the live progress UI (RLS-scoped through the SSR client).
// It carries the finished report, so an unverified caller reads an empty run.
export async function getDdProgressAction(companyProfileId: string): Promise<DdProgress> {
  if (await requireVerified()) return { run: null, steps: [] };
  return getDdProgress(companyProfileId);
}
