"use server";

// Metric dictionary management: fund customs and retire toggles. Built-ins
// live in code (metrics.ts); a custom row with a built-in key overlays it, and
// status 'retired' removes the key from extraction without touching stored
// observations or ledger rows.

import { revalidatePath } from "next/cache";
import { getActiveContext } from "@/lib/funds/context";
import type { ActionResult } from "@/lib/inbound/deal-actions";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { builtInByKey, normalizeAlias } from "./metrics";

async function authorizeScope(): Promise<
  { ok: true; userId: string | null; fundId: string | null } | { ok: false; error: string }
> {
  const { context } = await getActiveContext();
  if (context.kind === "fund" && context.role === "viewer") {
    return { ok: false, error: "Only fund members can edit metrics. Viewers are read-only." };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Not signed in." };
  // Server Actions resolve by action ID, not by URL, so the proxy's email gate
  // never runs for them. Every entry point re-checks the claim itself.
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }
  return {
    ok: true,
    userId: context.kind === "personal" ? user.id : null,
    fundId: context.kind === "fund" ? context.fund.id : null,
  };
}

export interface CustomMetricInput {
  key?: string; // omitted on create: derived from the label
  label: string;
  unit: "usd" | "pct" | "count" | "months";
  kind: "point_in_time" | "flow";
  direction: "up" | "down";
  aliases: string[];
}

export async function savePulseMetric(input: CustomMetricInput): Promise<ActionResult> {
  const auth = await authorizeScope();
  if (!auth.ok) return auth;
  const label = input.label.trim();
  if (!label) return { ok: false, error: "Give the metric a name." };
  const key =
    input.key ??
    normalizeAlias(label)
      .replace(/ /g, "_")
      .slice(0, 40)
      .replace(/^_+|_+$/g, "");
  if (!/^[a-z][a-z0-9_]*$/.test(key)) {
    return { ok: false, error: "The metric name needs at least one letter." };
  }

  // Select-then-write rather than upsert: the per-scope uniques are PARTIAL
  // indexes (WHERE fund_id/user_id IS NOT NULL), which a bare ON CONFLICT
  // target cannot match (42P10). A racing duplicate insert still lands on the
  // unique index and is retried as an update.
  const svc = createServiceClient();
  const row = {
    user_id: auth.userId,
    fund_id: auth.fundId,
    key,
    label,
    unit: input.unit,
    kind: input.kind,
    direction: input.direction,
    aliases: [...new Set(input.aliases.map(normalizeAlias).filter(Boolean))] as unknown as Json,
    status: "active",
  };
  const findExisting = () => {
    let q = svc.from("pulse_metrics").select("id").eq("key", key);
    q = auth.fundId ? q.eq("fund_id", auth.fundId) : q.eq("user_id", auth.userId ?? "");
    return q.maybeSingle();
  };
  const { data: existing } = await findExisting();

  let error: { code?: string; message?: string } | null = null;
  if (existing) {
    ({ error } = await svc.from("pulse_metrics").update(row).eq("id", existing.id));
  } else {
    ({ error } = await svc.from("pulse_metrics").insert(row));
    if (error?.code === "23505") {
      // Lost a creation race; the winner's row is the target now.
      const { data: raced } = await findExisting();
      if (raced) ({ error } = await svc.from("pulse_metrics").update(row).eq("id", raced.id));
    }
  }
  if (error) {
    console.error("[pulse/metrics] save failed:", error);
    return { ok: false, error: "Could not save the metric." };
  }
  revalidatePath("/pulse/metrics");
  return { ok: true, data: undefined };
}

// Retire/un-retire a key. For a built-in with no custom row yet, retiring
// creates the overlay row carrying the built-in's definition.
export async function setPulseMetricStatus(
  key: string,
  status: "active" | "retired",
): Promise<ActionResult> {
  const auth = await authorizeScope();
  if (!auth.ok) return auth;

  const svc = createServiceClient();
  let query = svc.from("pulse_metrics").select("id").eq("key", key);
  query = auth.fundId ? query.eq("fund_id", auth.fundId) : query.eq("user_id", auth.userId ?? "");
  const { data: existing } = await query.maybeSingle();

  if (existing) {
    const { error } = await svc
      .from("pulse_metrics")
      .update({ status, retired_at: status === "retired" ? new Date().toISOString() : null })
      .eq("id", existing.id);
    if (error) return { ok: false, error: "Could not update the metric." };
  } else {
    const def = builtInByKey.get(key);
    if (!def) return { ok: false, error: "Unknown metric." };
    const { error } = await svc.from("pulse_metrics").insert({
      user_id: auth.userId,
      fund_id: auth.fundId,
      key: def.key,
      label: def.label,
      unit: def.unit,
      kind: def.kind,
      direction: def.direction,
      aliases: def.aliases as unknown as Json,
      delta_review_threshold: def.deltaReviewThreshold,
      status,
      retired_at: status === "retired" ? new Date().toISOString() : null,
    });
    if (error) return { ok: false, error: "Could not update the metric." };
  }
  revalidatePath("/pulse/metrics");
  return { ok: true, data: undefined };
}
