"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { requireVerified } from "@/lib/auth/queries";
import { markScopeScoresStale } from "@/lib/flow/score/run";
import type { ActionResult } from "@/lib/funds/types";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { extractionErrorMessage, extractThesis } from "./groq";
import { emptyThesisFields } from "./schema";
import type { ThesisExtraction, ThesisFields, ThesisScope, ThesisStatus } from "./types";

const MODEL_LABEL = "openai/gpt-oss-120b";

// Run the LLM extraction. Returns suggestions only — nothing is persisted until
// the user reviews and saves. On failure the UI lets the user fill fields in by
// hand, so this never blocks onboarding.
export async function extractThesisAction(
  rawText: string,
): Promise<ActionResult<ThesisExtraction>> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const text = (rawText ?? "").trim();
  if (text.length < 12) {
    return { ok: false, error: "Add a little more about your thesis so we can analyze it." };
  }
  try {
    const extraction = await extractThesis(text);
    return { ok: true, data: extraction };
  } catch (err) {
    return { ok: false, error: extractionErrorMessage(err) };
  }
}

interface SaveThesisInput {
  scope: ThesisScope;
  fundId?: string | null;
  rawThesis: string;
  fields: ThesisFields;
  uncertainFields?: string[];
  status: ThesisStatus;
}

// Insert-or-update the thesis for a scope. RLS enforces who may write:
// personal => the owner; fund => fund admins. The unique partial indexes back
// up the select-then-write against a concurrent double-submit.
export async function saveThesis(input: SaveThesisInput): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You are not signed in." };
  // Server Actions resolve by action ID, not by URL, so the proxy's email gate
  // never runs for them. Every entry point re-checks the claim itself.
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  const isFund = input.scope === "fund";
  if (isFund && !input.fundId) return { ok: false, error: "Missing fund." };

  const fields = { ...emptyThesisFields(), ...input.fields };
  const extraction = {
    model: MODEL_LABEL,
    uncertainFields: input.uncertainFields ?? [],
    extractedAt: new Date().toISOString(),
  };
  const payload = {
    raw_thesis: input.rawThesis ?? "",
    fields: fields as unknown as Json,
    extraction: extraction as unknown as Json,
    status: input.status,
    updated_by: user.id,
  };

  const filterCol = isFund ? "fund_id" : "user_id";
  const filterVal = isFund ? (input.fundId as string) : user.id;

  const { data: existing } = await supabase
    .from("theses")
    .select("id")
    .eq(filterCol, filterVal)
    .maybeSingle();

  if (existing) {
    const { data, error } = await supabase
      .from("theses")
      .update(payload)
      .eq("id", existing.id)
      .select("id");
    if (error) return { ok: false, error: writeError(isFund) };
    if (!data?.length) return { ok: false, error: permissionError(isFund) };
  } else {
    const insertRow = {
      ...payload,
      fund_id: isFund ? (input.fundId as string) : null,
      user_id: isFund ? null : user.id,
    };
    const { data, error } = await supabase.from("theses").insert(insertRow).select("id");
    if (error) {
      if (error.code === "23505") return { ok: true }; // created concurrently
      if (error.code === "42501") return { ok: false, error: permissionError(isFund) };
      return { ok: false, error: writeError(isFund) };
    }
    if (!data?.length) return { ok: false, error: permissionError(isFund) };
  }

  // The thesis changed: open deals' fit scores are stale. Mark them (the UI dims
  // the old number with "Rescoring") and let the score cron drain the rescores.
  // Deals already in diligence/passed keep their score as a historical record.
  after(() =>
    markScopeScoresStale(
      isFund ? { userId: null, fundId: input.fundId as string } : { userId: user.id, fundId: null },
    ).catch((e) => console.error("[thesis] stale-marking scores failed:", e)),
  );

  revalidatePath("/", "layout");
  revalidatePath("/settings");
  return { ok: true };
}

function writeError(isFund: boolean): string {
  return isFund ? "Could not save the fund thesis." : "Could not save your thesis.";
}

function permissionError(isFund: boolean): string {
  return isFund
    ? "Only fund admins can edit the thesis."
    : "You do not have permission to do that.";
}
