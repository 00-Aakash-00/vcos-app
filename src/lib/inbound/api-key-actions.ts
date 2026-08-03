"use server";

import { revalidatePath } from "next/cache";
import { requireVerified } from "@/lib/auth/queries";
import { getActiveContext } from "@/lib/funds/context";
import { createClient } from "@/lib/supabase/server";
import { generateRawKey, hashKey } from "./api-keys";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

// Mint an API key for the active scope (personal or the active fund). Returns the
// raw token ONCE — only its hash is stored. RLS gates who may create fund keys.
export async function createApiKey(
  label: string,
): Promise<ActionResult<{ token: string; prefix: string }>> {
  const { context } = await getActiveContext();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not authenticated." };
  // Second layer behind the proxy gate: minting a key is the abuse path that
  // would otherwise outlive an unverified session.
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email before creating an API key." };
  }

  const raw = generateRawKey();
  const prefix = raw.slice(0, 16);
  const scope =
    context.kind === "fund"
      ? { fund_id: context.fund.id, user_id: null }
      : { user_id: user.id, fund_id: null };

  const { error } = await supabase.from("api_keys").insert({
    ...scope,
    token_hash: hashKey(raw),
    token_prefix: prefix,
    label: label.trim() || null,
    created_by: user.id,
  });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/settings");
  return { ok: true, data: { token: raw, prefix } };
}

export async function revokeApiKey(id: string): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { error } = await supabase
    .from("api_keys")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/settings");
  return { ok: true, data: undefined };
}
