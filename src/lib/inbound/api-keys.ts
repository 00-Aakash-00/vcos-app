import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { getActiveContext } from "@/lib/funds/context";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

// API keys authenticate the public intake endpoint. We store only the SHA-256
// hash; the raw token is shown to the user exactly once at creation. Each key is
// scoped to a user (personal) or a fund — submissions land in that scope's Flow.

export function generateRawKey(): string {
  return `vcos_live_${randomBytes(24).toString("hex")}`;
}

export function hashKey(raw: string): string {
  return createHash("sha256").update(raw.trim()).digest("hex");
}

export interface ApiKeyRow {
  id: string;
  label: string | null;
  tokenPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

// Keys for the active scope (personal => fund_id null; fund => the active fund).
export const listApiKeys = cache(async (): Promise<ApiKeyRow[]> => {
  const { context } = await getActiveContext();
  const supabase = await createClient();
  let query = supabase
    .from("api_keys")
    .select("id, label, token_prefix, created_at, last_used_at, revoked_at");
  query =
    context.kind === "fund" ? query.eq("fund_id", context.fund.id) : query.is("fund_id", null);
  const { data } = await query.order("created_at", { ascending: false });
  return (data ?? []).map((r) => ({
    id: r.id,
    label: r.label,
    tokenPrefix: r.token_prefix,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
    revokedAt: r.revoked_at,
  }));
});

// Resolve a presented raw key to its scope (for the public endpoint). Uses the
// service client (the caller is unauthenticated). Returns null if unknown/revoked.
export async function verifyApiKey(
  raw: string,
): Promise<{ userId: string | null; fundId: string | null } | null> {
  const token = raw.trim();
  if (!token) return null;
  const db = createServiceClient();
  const { data } = await db
    .from("api_keys")
    .select("id, user_id, fund_id, revoked_at")
    .eq("token_hash", hashKey(token))
    .maybeSingle();
  if (!data || data.revoked_at) return null;
  await db.from("api_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return { userId: data.user_id, fundId: data.fund_id };
}
