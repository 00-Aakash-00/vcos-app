"use server";

// Server actions for the Flow fit panel: re-score, manual routing assignment,
// and pass-note drafting. Reads go through the authenticated client (RLS is the
// visibility gate); deal_scores writes go through the service role (clients
// have no write policy there).

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireVerified } from "@/lib/auth/queries";
import type { ActionResult } from "@/lib/inbound/deal-actions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { draftPassNote, type PassNoteInputs } from "./pass-note";
import { ensureScoreQueued, kickScoreRun } from "./run";
import type { DimensionAssessment } from "./types";

// The authenticated visibility check: can this user see this profile at all?
async function visibleProfile(
  profileId: string,
): Promise<{ id: string; fund_id: string | null; company_name: string | null } | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("company_profiles")
    .select("id, fund_id, company_name")
    .eq("id", profileId)
    .maybeSingle();
  return data ?? null;
}

// Manual re-score from the drawer. Enqueues, then hands the run to the dd cron
// route (kickScoreRun) whose duration budget fits a multi-minute score — a
// server action's after() may be killed long before that on Vercel. The
// minutely cron drain is the guarantee either way.
export async function rescoreDeal(profileId: string): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const profile = await visibleProfile(profileId);
  if (!profile) return { ok: false, error: "Deal not found." };

  try {
    await ensureScoreQueued(createServiceClient(), profileId);
  } catch (e) {
    console.error("[flow/score] rescore enqueue failed:", e);
    return { ok: false, error: "Could not queue the rescore." };
  }
  after(() => kickScoreRun(profileId));
  revalidatePath("/");
  return { ok: true, data: undefined };
}

// Manual routing: assign a deal to a fund member (or clear it). The write goes
// through the authenticated client, so company_profiles_update RLS (owner or
// fund member) is the authorization; we additionally validate the target is a
// member of the deal's fund.
export async function assignDeal(
  profileId: string,
  assigneeId: string | null,
): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("company_profiles")
    .select("id, fund_id")
    .eq("id", profileId)
    .maybeSingle();
  if (!profile) return { ok: false, error: "Deal not found." };
  if (!profile.fund_id) return { ok: false, error: "Assignment is for fund deals." };

  if (assigneeId) {
    const { data: member } = await supabase
      .from("fund_members")
      .select("user_id")
      .eq("fund_id", profile.fund_id)
      .eq("user_id", assigneeId)
      .maybeSingle();
    if (!member) return { ok: false, error: "That person is not a member of this fund." };
  }

  // RLS note: a viewer-role member can SELECT this profile but cannot update it.
  // PostgREST surfaces that as a SILENT 0-row update (no error), so check the
  // returned rows, and translate the explicit privilege error when it appears.
  const { data: updated, error } = await supabase
    .from("company_profiles")
    .update({ assigned_to: assigneeId })
    .eq("id", profileId)
    .select("id");
  if (error?.code === "42501" || (!error && (updated?.length ?? 0) === 0)) {
    return { ok: false, error: "Only fund members can assign deals. Viewers are read-only." };
  }
  if (error) return { ok: false, error: "Could not update the assignment." };
  revalidatePath("/");
  return { ok: true, data: undefined };
}

// Draft (or redraft) the pass note for a deal. Inputs are limited to names plus
// the fund's own thesis-basis lines; the result is stored for the panel and
// returned for immediate display. Copy-only — nothing is ever sent.
export async function generatePassNote(profileId: string): Promise<ActionResult<string>> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("company_profiles")
    .select(
      "id, fund_id, source, company_name, inbound_messages(from_name), funds(name), deal_scores(dimensions, status)",
    )
    .eq("id", profileId)
    .maybeSingle();
  if (!profile) return { ok: false, error: "Deal not found." };

  const scoreRow = Array.isArray(profile.deal_scores)
    ? profile.deal_scores[0]
    : profile.deal_scores;
  if (!scoreRow || !["scored", "insufficient"].includes(scoreRow.status ?? "")) {
    return { ok: false, error: "Score this deal first, then draft the note." };
  }

  const message = Array.isArray(profile.inbound_messages)
    ? profile.inbound_messages[0]
    : profile.inbound_messages;
  const fund = Array.isArray(profile.funds) ? profile.funds[0] : profile.funds;

  const inputs: PassNoteInputs = {
    // A sender name only exists on real email intakes; manual/API deals carry a
    // placeholder ("Manually added") that must never become "Hi Manually,".
    senderName: profile.source === "email" ? (message?.from_name ?? null) : null,
    companyName: profile.company_name,
    workspaceName: fund?.name ?? null,
    dimensions: Array.isArray(scoreRow.dimensions)
      ? (scoreRow.dimensions as unknown as DimensionAssessment[])
      : [],
  };

  try {
    const note = await draftPassNote(inputs);
    await createServiceClient()
      .from("deal_scores")
      .update({ pass_note: note, pass_note_at: new Date().toISOString() })
      .eq("company_profile_id", profileId);
    revalidatePath("/");
    return { ok: true, data: note };
  } catch (e) {
    console.error("[flow/score] pass note failed:", e);
    return { ok: false, error: "Could not draft the note. Try again." };
  }
}
