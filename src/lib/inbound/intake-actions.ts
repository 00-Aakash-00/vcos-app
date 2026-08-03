"use server";

import { revalidatePath } from "next/cache";
import { getActiveContext } from "@/lib/funds/context";
import { createClient } from "@/lib/supabase/server";
import { processIntakeNow } from "./actions";
import { createIntake } from "./intake";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

// Manually add a deal: a deck upload and/or notes. Both feed the SAME extraction
// pipeline (deck -> LlamaParse markdown + notes as grounding). Processed inline so
// the profile is ready when the modal closes; it lands in the active scope's Flow
// with source "manual" and is fully editable afterward.
export async function addManualDeal(
  formData: FormData,
): Promise<ActionResult<{ profileId: string | null }>> {
  const notes = String(formData.get("notes") ?? "").trim();
  const company = String(formData.get("company") ?? "").trim();
  const fileEntry = formData.get("deck");
  const hasFile = fileEntry instanceof File && fileEntry.size > 0;
  if (!hasFile && !notes && !company) {
    return { ok: false, error: "Add a pitch deck or some notes to get started." };
  }

  const { context } = await getActiveContext();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };
  // Server Actions resolve by action ID, not by URL, so the proxy's email gate
  // never runs for them. Every entry point re-checks the claim itself.
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  const body = [company ? `Company: ${company}` : "", notes].filter(Boolean).join("\n\n");
  let deck: { bytes: Buffer; filename: string; contentType: string } | null = null;
  if (hasFile) {
    const f = fileEntry as File;
    deck = {
      bytes: Buffer.from(await f.arrayBuffer()),
      filename: f.name,
      contentType: f.type || "application/octet-stream",
    };
  }

  let messageId: string;
  try {
    messageId = await createIntake({
      userId: context.kind === "fund" ? null : user.id,
      fundId: context.kind === "fund" ? context.fund.id : null,
      source: "manual",
      fromName: "Manually added",
      subject: company || "Manually added deal",
      bodyText: body || null,
      notes: notes || null,
      deck,
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Could not create the deal." };
  }

  try {
    await processIntakeNow(messageId);
  } catch (e) {
    // Records persist; the cron backstops a long parse. Don't fail the UX.
    console.error("[manual] inline processing failed (cron will retry):", e);
  }

  revalidatePath("/");
  const { data: cp } = await supabase
    .from("company_profiles")
    .select("id")
    .eq("message_id", messageId)
    .maybeSingle();
  return { ok: true, data: { profileId: cp?.id ?? null } };
}
