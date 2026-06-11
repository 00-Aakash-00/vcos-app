// Score-run orchestration on the single deal_scores row (result + run state in
// one): atomic fenced claim (the runTermsRun semantics), content-fingerprint
// no-ops so every trigger is safe to over-fire, a conditional-upsert enqueue,
// the cron drain, and the convergence sweep. All writes go through the service
// role; clients only read.

import type { CompanyProfileCells } from "@/lib/inbound/types";
import { emptyProfile } from "@/lib/inbound/types";
import type { Json, TablesUpdate } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { emptyThesisFields } from "@/lib/thesis/schema";
import type { ThesisFields } from "@/lib/thesis/types";
import { computeDealFit } from "./compute";
import { SCORING_MODEL } from "./facets";
import { profileFingerprint, thesisFingerprint } from "./fingerprint";
import { critiqueAndExplain } from "./rationale";
import { RUBRIC_VERSION } from "./types";

type Svc = ReturnType<typeof createServiceClient>;

// A run that has held its claim longer than this is presumed dead and re-claimable.
const STUCK_AFTER_MS = 10 * 60 * 1000;

// Profile statuses whose scores stay live (the freeze rule: deals already in
// diligence or passed keep their score as a historical record).
const OPEN_PROFILE_STATUSES = ["extracted", "reviewing"] as const;

interface ScopeRef {
  userId: string | null;
  fundId: string | null;
}

interface LoadedThesis {
  id: string;
  fields: ThesisFields;
  rawThesis: string;
  fingerprint: string;
}

function toFields(value: unknown): ThesisFields {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { ...emptyThesisFields(), ...(value as Partial<ThesisFields>) };
  }
  return emptyThesisFields();
}

function toCells(value: unknown): CompanyProfileCells {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { ...emptyProfile(), ...(value as Partial<CompanyProfileCells>) };
  }
  return emptyProfile();
}

// A thesis is usable for scoring when it constrains SOMETHING: any structured
// field, or enough free text to read against. Exported for the Flow page, which
// derives the no-thesis UI state from the same predicate.
export function usableThesis(fields: ThesisFields, rawThesis: string): boolean {
  if (rawThesis.trim().length >= 40) return true;
  if (fields.stages.length || fields.sectors.length || fields.geographies.length) return true;
  if (fields.business_models.length) return true;
  if (fields.check_size_min_usd != null || fields.check_size_max_usd != null) return true;
  for (const key of [
    "anti_thesis",
    "founder_preferences",
    "traction_requirements",
    "thesis_summary",
  ] as const) {
    const v = fields[key];
    if (typeof v === "string" && v.trim()) return true;
  }
  return false;
}

// Load the OWNING scope's thesis (fund deal -> fund thesis; personal deal ->
// that user's personal thesis). Returns null when absent or unusable.
async function loadScopeThesis(svc: Svc, scope: ScopeRef): Promise<LoadedThesis | null> {
  const q = svc.from("theses").select("id, raw_thesis, fields, status");
  const { data } = scope.fundId
    ? await q.eq("fund_id", scope.fundId).maybeSingle()
    : await q.eq("user_id", scope.userId ?? "").maybeSingle();
  if (!data) return null;
  const fields = toFields(data.fields);
  const rawThesis = data.raw_thesis ?? "";
  if (!usableThesis(fields, rawThesis)) return null;
  return {
    id: data.id,
    fields,
    rawThesis,
    fingerprint: thesisFingerprint(fields, rawThesis),
  };
}

// ---- Enqueue --------------------------------------------------------------------

// Idempotent enqueue: insert (the unique index turns a duplicate into a 23505
// treated as "row exists"), then flip terminal rows back to queued. Active rows
// (queued/running) are left alone. Skips silently when the scope has no usable
// thesis — the UI derives the no-thesis state from the thesis itself.
export async function ensureScoreQueued(svc: Svc, profileId: string): Promise<void> {
  const { data: profile } = await svc
    .from("company_profiles")
    .select("id, user_id, fund_id")
    .eq("id", profileId)
    .maybeSingle();
  if (!profile) return;

  const thesis = await loadScopeThesis(svc, { userId: profile.user_id, fundId: profile.fund_id });
  if (!thesis) return;

  const { error } = await svc.from("deal_scores").insert({
    company_profile_id: profileId,
    user_id: profile.user_id,
    fund_id: profile.fund_id,
    thesis_id: thesis.id,
    status: "queued",
  });
  if (!error) return;
  if (error.code !== "23505") throw error;

  await svc
    .from("deal_scores")
    .update({ status: "queued", error: null })
    .eq("company_profile_id", profileId)
    .in("status", ["scored", "insufficient", "stale", "failed"]);
}

// Immediate-start hook: hand the (multi-minute) run to the dd cron route,
// whose maxDuration budget fits it — a server action's after() may be killed
// long before a score finishes on Vercel. Fire-and-forget; on any failure the
// minutely cron drain picks the queued row up anyway, so this only buys speed.
export async function kickScoreRun(profileId: string): Promise<void> {
  const base = process.env.NEXT_PUBLIC_SITE_URL;
  const secret = process.env.CRON_SECRET;
  if (!base || !secret) return; // cron drain remains the guarantee
  try {
    await fetch(`${base}/api/cron/dd`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
      body: JSON.stringify({ scoreProfileId: profileId }),
    });
  } catch (e) {
    console.error("[flow/score] kick failed (cron will drain):", e);
  }
}

// ---- The run ----------------------------------------------------------------------

export async function runDealScore(profileId: string): Promise<void> {
  const svc = createServiceClient();

  // Fingerprint pre-check: a fresh terminal row at the current rubric means the
  // enqueue was redundant — resolve without model calls. (A racing edit just
  // means one extra run later; the sweep converges.)
  const { data: existing } = await svc
    .from("deal_scores")
    .select("id, status, thesis_fingerprint, profile_fingerprint, rubric_version")
    .eq("company_profile_id", profileId)
    .maybeSingle();
  if (!existing) return;

  const { data: profile } = await svc
    .from("company_profiles")
    .select("id, user_id, fund_id, fields, status")
    .eq("id", profileId)
    .maybeSingle();
  if (!profile) return;

  const scope: ScopeRef = { userId: profile.user_id, fundId: profile.fund_id };
  const thesis = await loadScopeThesis(svc, scope);
  const cells = toCells(profile.fields);
  const pf = profileFingerprint(cells);

  if (
    ["scored", "insufficient"].includes(existing.status) &&
    existing.thesis_fingerprint === (thesis?.fingerprint ?? null) &&
    existing.profile_fingerprint === pf &&
    existing.rubric_version === RUBRIC_VERSION
  ) {
    return; // content unchanged; the stored score is current
  }

  // Atomic fenced claim (the ts_runs pattern): queued/stale/failed rows, or a
  // running row whose claim went stale.
  const claimStamp = new Date().toISOString();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();
  const { data: claimed } = await svc
    .from("deal_scores")
    .update({ status: "running", started_at: claimStamp, error: null })
    .eq("company_profile_id", profileId)
    .or(
      `status.in.(queued,stale,failed),and(status.eq.running,started_at.lt."${stuckBefore}"),and(status.eq.running,started_at.is.null)`,
    )
    .select("id")
    .maybeSingle();
  if (!claimed) return; // another worker holds a live claim

  // Fenced write. Returns false when the claim was lost (another worker
  // re-claimed the row, e.g. stuck-takeover); the new owner finishes the row,
  // so the loser must stop writing — a silent 0-row update would otherwise
  // hide the hand-off.
  const fenced = async (patch: TablesUpdate<"deal_scores">): Promise<boolean> => {
    const { data } = await svc
      .from("deal_scores")
      .update(patch)
      .eq("company_profile_id", profileId)
      .eq("started_at", claimStamp)
      .select("id");
    const held = (data?.length ?? 0) > 0;
    if (!held) console.warn(`[flow/score] claim lost for ${profileId}; yielding to the new owner`);
    return held;
  };
  const terminal = (patch: TablesUpdate<"deal_scores">) =>
    fenced({ ...patch, finished_at: new Date().toISOString() });

  try {
    if (!thesis) {
      await terminal({
        status: "failed",
        error: "No thesis for this workspace.",
        score: null,
        band: null,
      });
      return;
    }

    const fit = await computeDealFit(cells, thesis.fields, thesis.rawThesis);

    // Persist the numbers NOW (the table can rank while prose still runs). A
    // lost claim here means another worker owns the row; stop immediately.
    const held = await fenced({
      score: fit.outcome.score,
      band: fit.outcome.band,
      coverage_pct: fit.outcome.coveragePct,
      summary_line: fit.outcome.summaryLine,
      dimensions: fit.dimensions as unknown as Json,
      anti_thesis: fit.antiThesis as unknown as Json,
      thesis_id: thesis.id,
      thesis_fingerprint: thesis.fingerprint,
      profile_fingerprint: pf,
      rubric_version: RUBRIC_VERSION,
      model: SCORING_MODEL,
    });
    if (!held) return;

    // Critic (downgrade-only) + partner-readable rationale. Degradation inside;
    // never throws.
    const explained = await critiqueAndExplain(cells, thesis, fit);

    await terminal({
      status: fit.outcome.status,
      dimensions: explained.dimensions as unknown as Json,
      anti_thesis: explained.antiThesis as unknown as Json,
      // The critic may have downgraded the only verified conflict, which can
      // change the cap/band — explained carries the final outcome.
      score: explained.outcome.score,
      band: explained.outcome.band,
      summary_line: explained.outcome.summaryLine,
      rationale: explained.rationale,
      error: null,
    });
  } catch (e) {
    console.error(`[flow/score] run failed for ${profileId}:`, e);
    await terminal({ status: "failed", error: e instanceof Error ? e.message : String(e) });
  }
}

// ---- Cron drain ---------------------------------------------------------------------

export async function processPendingDealScores(maxRuns = 3): Promise<{ processed: string[] }> {
  const svc = createServiceClient();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();

  const { data: pending } = await svc
    .from("deal_scores")
    .select("company_profile_id")
    .in("status", ["queued", "stale"])
    .order("updated_at", { ascending: true })
    .limit(maxRuns);
  const { data: stuck } = await svc
    .from("deal_scores")
    .select("company_profile_id")
    .eq("status", "running")
    .lt("started_at", stuckBefore)
    .limit(maxRuns);

  const ids = [
    ...new Set([...(pending ?? []), ...(stuck ?? [])].map((r) => r.company_profile_id)),
  ].slice(0, maxRuns);
  for (const id of ids) {
    await runDealScore(id).catch((e) => console.error("[cron/score] run failed", id, e));
  }
  return { processed: ids };
}

// ---- Convergence sweep ----------------------------------------------------------------

// (a) Backfill: open deals with a usable thesis but no score row. (b) Staleness:
// terminal rows whose fingerprints or rubric drifted, open deals only (the
// freeze rule). Bounded per tick; re-running is a no-op once content matches.
export async function sweepDealScores(): Promise<{ enqueued: number; requeued: number }> {
  const svc = createServiceClient();
  let enqueued = 0;
  let requeued = 0;

  // (a) Backfill open profiles with no deal_scores row.
  const { data: openProfiles } = await svc
    .from("company_profiles")
    .select("id, deal_scores(id)")
    .in("status", [...OPEN_PROFILE_STATUSES])
    .order("created_at", { ascending: true })
    .limit(40);
  const missing = (openProfiles ?? []).filter(
    (p) => !(Array.isArray(p.deal_scores) ? p.deal_scores.length : p.deal_scores),
  );
  for (const p of missing.slice(0, 10)) {
    try {
      await ensureScoreQueued(svc, p.id);
      enqueued++;
    } catch (e) {
      console.error("[cron/score] backfill enqueue failed", p.id, e);
    }
  }

  // (b) Fingerprint/rubric drift on terminal rows of OPEN deals.
  const { data: terminalRows } = await svc
    .from("deal_scores")
    .select(
      "company_profile_id, thesis_fingerprint, profile_fingerprint, rubric_version, company_profiles(status, fields, user_id, fund_id)",
    )
    .in("status", ["scored", "insufficient"])
    .order("updated_at", { ascending: true })
    .limit(15);

  // Compute each scope's thesis fingerprint once.
  const thesisCache = new Map<string, string | null>();
  for (const row of terminalRows ?? []) {
    const prof = Array.isArray(row.company_profiles)
      ? row.company_profiles[0]
      : row.company_profiles;
    if (!prof || !(OPEN_PROFILE_STATUSES as readonly string[]).includes(prof.status)) continue;

    const scopeKey = prof.fund_id ? `f:${prof.fund_id}` : `u:${prof.user_id}`;
    if (!thesisCache.has(scopeKey)) {
      const thesis = await loadScopeThesis(svc, { userId: prof.user_id, fundId: prof.fund_id });
      thesisCache.set(scopeKey, thesis?.fingerprint ?? null);
    }
    const tf = thesisCache.get(scopeKey) ?? null;
    const pfNow = profileFingerprint(toCells(prof.fields));

    const drifted =
      row.rubric_version !== RUBRIC_VERSION ||
      row.thesis_fingerprint !== tf ||
      row.profile_fingerprint !== pfNow;
    if (!drifted) continue;

    // Freeze re-check just before the write: the profile may have moved to
    // diligence/passed since the batch read above. (A millisecond race remains;
    // its worst case is one honest rescore of a just-frozen deal — the freeze
    // rule is a UX semantic, not a safety invariant.)
    const { data: fresh } = await svc
      .from("company_profiles")
      .select("status")
      .eq("id", row.company_profile_id)
      .maybeSingle();
    if (!fresh || !(OPEN_PROFILE_STATUSES as readonly string[]).includes(fresh.status)) continue;

    const { error } = await svc
      .from("deal_scores")
      .update({ status: "stale" })
      .eq("company_profile_id", row.company_profile_id)
      .in("status", ["scored", "insufficient"]);
    if (!error) requeued++;
  }

  return { enqueued, requeued };
}

// ---- Thesis-save hook --------------------------------------------------------------------

// One statement per scope: mark open deals' terminal scores stale so the UI
// dims the old number with "Rescoring" immediately; the cron drains them.
export async function markScopeScoresStale(scope: ScopeRef): Promise<void> {
  const svc = createServiceClient();
  const profilesQ = svc
    .from("company_profiles")
    .select("id")
    .in("status", [...OPEN_PROFILE_STATUSES]);
  const { data: profiles } = scope.fundId
    ? await profilesQ.eq("fund_id", scope.fundId)
    : await profilesQ.eq("user_id", scope.userId ?? "");
  const ids = (profiles ?? []).map((p) => p.id);
  if (!ids.length) return;

  await svc
    .from("deal_scores")
    .update({ status: "stale" })
    .in("company_profile_id", ids)
    .in("status", ["scored", "insufficient", "failed"]);

  // Open deals that have never been scored under any thesis (e.g. the thesis
  // was just created): enqueue them now rather than waiting for the sweep.
  const { data: existing } = await svc
    .from("deal_scores")
    .select("company_profile_id")
    .in("company_profile_id", ids);
  const have = new Set((existing ?? []).map((r) => r.company_profile_id));
  for (const id of ids.filter((i) => !have.has(i)).slice(0, 20)) {
    await ensureScoreQueued(svc, id).catch((e) =>
      console.error("[flow/score] post-thesis enqueue failed", id, e),
    );
  }
}
