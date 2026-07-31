// The deterministic orchestrator (Karpathy: keep the model on a leash; control flow
// is code). Runs each workstream subagent with bounded concurrency, writes a
// dd_run_steps row as live progress + audit trail, reuses already-succeeded steps
// (so a re-kick resumes rather than restarts), then synthesizes the IC memo.

import type { SupabaseClient } from "@supabase/supabase-js";
import pLimit from "p-limit";
import { enrichClarityDocument, rebuildCompanyWiki } from "@/lib/clarity/documents/enrich";
import type { Database, Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { loadRunContext, type RunContext } from "./context";
import type { Findings } from "./schemas";
import { runWorkstream } from "./subagent";
import { synthesizeReport, type WorkstreamResult } from "./synthesize";
import { verifyFindings } from "./verify";
import { WORKSTREAMS, type Workstream } from "./workstreams";

// Run workstreams in parallel; the paid Groq tier (250k TPM) handles it, and the
// AI SDK + withGroqRetry recover any 429s with backoff.
const CONCURRENCY = 5;
// Must exceed the cron route's maxDuration (800s) so a run that is still legitimately
// executing is never treated as stuck and reclaimed mid-flight by the minutely sweep
// (which would double-run the workstreams, burning Groq/E2B budget). A genuinely
// crashed invocation can run no longer than maxDuration, so it is always reclaimed
// once it passes this window.
const STUCK_AFTER_MS = 20 * 60 * 1000;

type Svc = SupabaseClient<Database>;

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function asFindings(value: unknown): Findings | null {
  if (value && typeof value === "object" && Array.isArray((value as Findings).claims)) {
    return value as Findings;
  }
  return null;
}

// Zero claims AND zero red flags is not a verdict, it is an empty workstream: the
// subagent produced no evidence in either direction. A workstream that researched and
// found the market unattractive still lands claims and red flags, so this only catches
// "produced nothing" (observed: a subagent decided the deck "was not provided", returned
// an empty findings object, and its step still recorded status 'succeeded').
function producedNothing(f: Findings): boolean {
  // openItems counts as output. A workstream that read the room and came back
  // with only "these documents were never supplied" has done exactly the job:
  // those gaps are what stop a deal looking safe because nobody looked. Treating
  // it as empty retried it, failed it, and dropped it from synthesis, deleting
  // the very finding this check exists to surface.
  return f.claims.length === 0 && f.redFlags.length === 0 && f.openItems.length === 0;
}

const EMPTY_STEP_ERROR =
  "This workstream produced no claims and no red flags on two attempts, so it contributed no evidence to the memo.";

type ExistingStep = { id: string; workstream: string; status: string; findings: unknown };

async function runOneWorkstream(
  svc: Svc,
  runId: string,
  ws: Workstream,
  ctx: RunContext,
  existing: ExistingStep | undefined,
): Promise<WorkstreamResult | null> {
  // Resume: reuse a prior successful step rather than re-running it.
  if (existing?.status === "succeeded") {
    const prior = asFindings(existing.findings);
    if (prior) return { key: ws.key, label: ws.label, findings: prior };
  }

  const startedAt = new Date().toISOString();
  let stepId = existing?.id ?? null;
  if (stepId) {
    await svc
      .from("dd_run_steps")
      .update({ status: "running", title: ws.label, started_at: startedAt, error: null })
      .eq("id", stepId);
  } else {
    const { data } = await svc
      .from("dd_run_steps")
      .insert({
        run_id: runId,
        workstream: ws.key,
        title: ws.label,
        status: "running",
        started_at: startedAt,
      })
      .select("id")
      .maybeSingle();
    stepId = data?.id ?? null;
  }

  try {
    const args = { workstream: ws, companyContext: ctx.companyContext, docs: ctx.docs };
    let attempt = await runWorkstream(args);
    let tokens = attempt.tokens;
    // An empty result is a stochastic subagent failure, not a finding, so give it one
    // more pass. Exactly one: a second empty result is terminal, so a workstream that
    // cannot produce evidence never loops on the Groq/E2B budget.
    if (producedNothing(attempt.findings)) {
      console.error(`[dd] workstream ${ws.key} produced no claims or flags; retrying once`);
      attempt = await runWorkstream(args);
      tokens += attempt.tokens;
    }
    const { findings, analysis, toolLog } = attempt;
    const empty = producedNothing(findings);
    if (stepId) {
      await svc
        .from("dd_run_steps")
        .update({
          // An empty workstream is failed, not succeeded: the progress list and the memo
          // (which renders succeeded steps only) must show it as missing rather than as a
          // clean bill of health. Findings + analysis are still stored as the audit trail.
          status: empty ? "failed" : "succeeded",
          error: empty ? EMPTY_STEP_ERROR : null,
          summary: findings.summary,
          findings: findings as unknown as Json,
          analysis,
          tool_log: toolLog as unknown as Json,
          tokens,
          finished_at: new Date().toISOString(),
        })
        .eq("id", stepId);
    }
    // Kept out of synthesis: an empty findings block would otherwise become a
    // "nothing could be reviewed" section in the IC memo.
    if (empty) return null;
    return { key: ws.key, label: ws.label, findings };
  } catch (e) {
    console.error(`[dd] workstream ${ws.key} failed:`, e);
    if (stepId) {
      // Preserve the partial evidence trail when the subagent attached it to the
      // error, so a failed step still shows which tools ran before it died.
      const partialLog = (e as { toolLog?: unknown }).toolLog;
      await svc
        .from("dd_run_steps")
        .update({
          status: "failed",
          error: errMsg(e),
          ...(Array.isArray(partialLog) ? { tool_log: partialLog as Json } : {}),
          finished_at: new Date().toISOString(),
        })
        .eq("id", stepId);
    }
    return null;
  }
}

// Process one DD run end to end. Idempotent + resumable: safe for the cron to
// re-invoke a stuck run.
export async function runDueDiligence(runId: string): Promise<void> {
  const svc = createServiceClient();

  const { data: run } = await svc
    .from("dd_runs")
    .select("id, status")
    .eq("id", runId)
    .maybeSingle();
  if (!run) return;
  if (run.status === "succeeded" || run.status === "canceled") return;

  // Atomically claim the run: only one invocation may own it. Claimable states are
  // queued/failed, or a 'running' run whose owner went stale (crashed invocation).
  // Postgres re-checks the WHERE on the locked row, so a concurrent second kick
  // matches zero rows and bails instead of double-running the workstreams.
  // claimStamp doubles as a fencing token: every later terminal write is conditioned
  // on started_at still being OUR stamp, so a stale invocation that was taken over
  // can never overwrite the new owner's report.
  const claimStamp = new Date().toISOString();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();
  const { data: claimed } = await svc
    .from("dd_runs")
    .update({ status: "running", started_at: claimStamp, error: null })
    .eq("id", runId)
    .or(
      `status.in.(queued,failed),and(status.eq.running,started_at.lt."${stuckBefore}"),and(status.eq.running,started_at.is.null)`,
    )
    .select("id");
  if (!claimed?.length) return;

  const ctx = await loadRunContext(runId);
  if (!ctx) {
    await svc
      .from("dd_runs")
      .update({
        status: "failed",
        error: "Investment not found.",
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId)
      .eq("started_at", claimStamp);
    return;
  }

  const { data: existingSteps } = await svc
    .from("dd_run_steps")
    .select("id, workstream, status, findings")
    .eq("run_id", runId);
  const byWorkstream = new Map<string, ExistingStep>(
    (existingSteps ?? []).map((s) => [s.workstream, s as ExistingStep]),
  );

  const limit = pLimit(CONCURRENCY);
  const results = await Promise.all(
    WORKSTREAMS.map((ws) =>
      limit(() => runOneWorkstream(svc, runId, ws, ctx, byWorkstream.get(ws.key))),
    ),
  );

  const ok = results.filter((r): r is WorkstreamResult => r !== null);
  if (ok.length === 0) {
    await svc
      .from("dd_runs")
      .update({
        status: "failed",
        error: "All workstreams failed.",
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId)
      .eq("started_at", claimStamp);
    return;
  }

  try {
    // Synthesis idempotency: a prior invocation may have synthesized and persisted
    // the report but crashed before the final status write. Reuse it rather than
    // paying for synthesis again.
    const { data: priorRun } = await svc
      .from("dd_runs")
      .select("report")
      .eq("id", runId)
      .maybeSingle();
    let stored = (priorRun?.report ?? null) as
      | (Record<string, unknown> & {
          verification?: unknown;
        })
      | null;

    if (!stored) {
      const report = await synthesizeReport({
        companyContext: ctx.companyContext,
        stage: ctx.stage,
        results: ok,
      });
      stored = report as unknown as Record<string, unknown>;
      // Persist immediately (fenced) so a crash between here and the final status
      // write cannot lose the memo or force a re-synthesis on retry.
      await svc
        .from("dd_runs")
        .update({ report: stored as unknown as Json })
        .eq("id", runId)
        .eq("started_at", claimStamp);
    }

    // Adversarial verification pass (independent skeptic). Best-effort: a failure
    // here must not lose the memo. Skipped when a reused report already carries one.
    if (!stored.verification) {
      const verification = await verifyFindings({
        companyContext: ctx.companyContext,
        results: ok,
      }).catch(() => null);
      if (verification) stored = { ...stored, verification };
    }
    await svc
      .from("dd_runs")
      .update({
        status: "succeeded",
        report: stored as unknown as Json,
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId)
      .eq("started_at", claimStamp);
  } catch (e) {
    await svc
      .from("dd_runs")
      .update({
        status: "failed",
        error: `Synthesis failed: ${errMsg(e)}`,
        finished_at: new Date().toISOString(),
      })
      .eq("id", runId)
      .eq("started_at", claimStamp);
  }
}

// Cron safety-net: pick up queued runs + runs stuck in 'running', and process them.
export async function processPendingRuns(maxRuns = 3): Promise<{ processed: string[] }> {
  const svc = createServiceClient();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();

  const { data: queued } = await svc
    .from("dd_runs")
    .select("id")
    .eq("status", "queued")
    .limit(maxRuns);
  const { data: stuck } = await svc
    .from("dd_runs")
    .select("id")
    .eq("status", "running")
    .lt("started_at", stuckBefore)
    .limit(maxRuns);

  const ids = [...new Set([...(queued ?? []), ...(stuck ?? [])].map((r) => r.id))].slice(
    0,
    maxRuns,
  );
  for (const id of ids) {
    await runDueDiligence(id).catch((e) => console.error("[cron/dd] run failed", id, e));
  }
  return { processed: ids };
}

// Cron safety-net for AI document understanding. The upload/parse path schedules
// enrichment + wiki rebuilds in after() tasks, but those can be dropped (a killed
// serverless invocation, a transient model outage, the bulk-upload rebuild race).
// This sweep re-kicks any document still needing enrichment and recompiles any wiki
// that has fallen behind its data room, so both converge within a cron tick.
const STUCK_DOC_MS = 5 * 60 * 1000;
const WIKI_RECENT_MS = 30 * 60 * 1000;

// Cron safety-net for stuck PARSING. The upload path schedules processClarityDocument
// in an after() task; if that task is dropped (a killed serverless invocation) or the
// final save fails transiently, a document can sit in 'parsing' forever -- the
// enrichment sweep above only looks at already-'parsed' docs. This finds documents
// stuck in queued/parsing past the window, touches updated_at (so they are not
// re-claimed every tick while a re-kick is back in flight), and returns their ids for
// the caller to re-kick off the request's critical path. The stuck window comfortably
// exceeds the max in-flight parse time (60 polls x 3s), so a live parse is never
// re-kicked. Re-parsing is idempotent (re-download + re-parse + upsert the result).
export async function claimStuckParseDocs(maxDocs = 5): Promise<string[]> {
  const svc = createServiceClient();
  const staleBefore = new Date(Date.now() - STUCK_DOC_MS).toISOString();
  const { data: stuck } = await svc
    .from("clarity_documents")
    .select("id")
    .in("parse_status", ["queued", "parsing"])
    .lt("updated_at", staleBefore)
    .limit(maxDocs);
  const ids = (stuck ?? []).map((d) => d.id);
  if (ids.length) {
    await svc.from("clarity_documents").update({ parse_status: "parsing" }).in("id", ids);
  }
  return ids;
}

export async function processPendingDocs(
  maxDocs = 5,
): Promise<{ enriched: string[]; rebuilt: string[] }> {
  const svc = createServiceClient();
  const staleBefore = new Date(Date.now() - STUCK_DOC_MS).toISOString();

  // 1. Documents parsed but not yet enriched: fresh 'pending' (any age), plus
  //    'failed'/'running' that have sat untouched past the stuck window (a retry that
  //    self-heals a transient outage, spaced out so a bad doc can't hot-loop).
  const { data: pending } = await svc
    .from("clarity_documents")
    .select("id")
    .eq("parse_status", "parsed")
    .eq("analysis_status", "pending")
    .limit(maxDocs);
  const { data: retry } = await svc
    .from("clarity_documents")
    .select("id")
    .eq("parse_status", "parsed")
    .in("analysis_status", ["failed", "running"])
    .lt("updated_at", staleBefore)
    .limit(maxDocs);

  const docIds = [...new Set([...(pending ?? []), ...(retry ?? [])].map((d) => d.id))].slice(
    0,
    maxDocs,
  );
  for (const id of docIds) {
    await enrichClarityDocument(id).catch((e) => console.error("[cron/docs] enrich failed", id, e));
  }

  const rebuilt = await sweepStaleWikis(svc, maxDocs);
  return { enriched: docIds, rebuilt };
}

// Recompile wikis that have fallen behind: a settled data room (nothing mid-analysis)
// whose newest enriched document is newer than the wiki, or whose wiki is stuck in
// 'building'/'failed'. Bounded to profiles with recent enrichment activity so the
// sweep stays cheap. Converges: a rebuild stamps the wiki newer than its docs.
async function sweepStaleWikis(svc: Svc, maxProfiles: number): Promise<string[]> {
  const recentBefore = new Date(Date.now() - WIKI_RECENT_MS).toISOString();
  const { data: recent } = await svc
    .from("clarity_documents")
    .select("company_profile_id")
    .eq("analysis_status", "done")
    .gt("updated_at", recentBefore)
    .order("updated_at", { ascending: false })
    .limit(200);
  const profileIds = [...new Set((recent ?? []).map((r) => r.company_profile_id))].slice(
    0,
    maxProfiles,
  );

  const rebuilt: string[] = [];
  for (const pid of profileIds) {
    // A straggler still being analyzed will trigger its own rebuild; skip for now.
    const { count: inflight } = await svc
      .from("clarity_documents")
      .select("id", { count: "exact", head: true })
      .eq("company_profile_id", pid)
      .in("analysis_status", ["pending", "running"]);
    if (inflight) continue;

    const { data: newest } = await svc
      .from("clarity_documents")
      .select("updated_at")
      .eq("company_profile_id", pid)
      .eq("analysis_status", "done")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data: wiki } = await svc
      .from("clarity_company_wiki")
      .select("status, updated_at")
      .eq("company_profile_id", pid)
      .maybeSingle();

    // A non-ready wiki is only rebuilt once it has been stuck past the window (a fresh
    // in-flight rebuild is left alone); a ready wiki is rebuilt when a doc is newer.
    const wikiAgeMs = wiki
      ? Date.now() - new Date(wiki.updated_at).getTime()
      : Number.POSITIVE_INFINITY;
    const stale =
      !wiki ||
      (wiki.status !== "ready" && wikiAgeMs > STUCK_DOC_MS) ||
      (wiki.status === "ready" && newest != null && wiki.updated_at < newest.updated_at);
    if (stale) {
      await rebuildCompanyWiki(pid).catch((e) =>
        console.error("[cron/docs] wiki rebuild failed", pid, e),
      );
      rebuilt.push(pid);
    }
  }
  return rebuilt;
}
