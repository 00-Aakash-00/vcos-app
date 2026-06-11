// The deterministic Terms orchestrator (clone of dd/orchestrate.ts with the
// hardened claim semantics): control flow is code, every stage writes a
// ts_run_steps row as live progress + audit trail, succeeded steps are reused on
// re-kick, and the cron is the safety net for parses and stuck runs.

import type { SupabaseClient } from "@supabase/supabase-js";
import pLimit from "p-limit";
import { getParseMarkdown, getParseStatus } from "@/lib/inbound/llamaparse";
import type { Database, Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { benchmarkTermSheet, summarizeTermSheet } from "./benchmark";
import { criticTermSheet } from "./critic";
import { type DraftSeeds, executeDraft } from "./draft";
import { explainGroup } from "./explain";
import { extractTermSheet } from "./extract";
import { NORMS_VERSION } from "./norms";
import { executePlaybook } from "./playbook";
import type { ClauseGroup, ClauseKey, ClauseRecord } from "./types";
import type { VerifiedTermSheet } from "./verify";

const STUCK_AFTER_MS = 10 * 60 * 1000;
const EXPLAIN_CONCURRENCY = 3;

type Svc = SupabaseClient<Database>;

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

interface SheetRow {
  id: string;
  title: string | null;
  status: string;
  document_markdown: string | null;
  clarity_document_id: string | null;
  parse_job_id: string | null;
  summary: Json;
}

// Resolve the sheet's document text: own markdown (paste/upload) or the linked
// data-room document's markdown.
async function loadMarkdown(svc: Svc, sheet: SheetRow): Promise<string | null> {
  if (sheet.document_markdown?.trim()) return sheet.document_markdown;
  if (sheet.clarity_document_id) {
    const { data } = await svc
      .from("clarity_documents")
      .select("markdown")
      .eq("id", sheet.clarity_document_id)
      .maybeSingle();
    if (data?.markdown?.trim()) return data.markdown;
  }
  return null;
}

type StepRow = { id: string; step: string; status: string; findings: unknown };

// Run one named step with resume-reuse: a previously succeeded step returns its
// stored findings instead of re-running (the dd_run_steps convention).
async function runStep<T>(
  svc: Svc,
  runId: string,
  existing: Map<string, StepRow>,
  step: string,
  title: string,
  fn: () => Promise<{ findings: T; summary?: string; tokens?: number }>,
  reuse?: (findings: unknown) => T | null,
): Promise<T> {
  const prior = existing.get(step);
  if (prior?.status === "succeeded" && reuse) {
    const reused = reuse(prior.findings);
    if (reused !== null) return reused;
  }

  const startedAt = new Date().toISOString();
  let stepId = prior?.id ?? null;
  if (stepId) {
    await svc
      .from("ts_run_steps")
      .update({ status: "running", title, started_at: startedAt, error: null })
      .eq("id", stepId);
  } else {
    const { data } = await svc
      .from("ts_run_steps")
      .insert({ run_id: runId, step, title, status: "running", started_at: startedAt })
      .select("id")
      .maybeSingle();
    stepId = data?.id ?? null;
  }

  try {
    const out = await fn();
    if (stepId) {
      await svc
        .from("ts_run_steps")
        .update({
          status: "succeeded",
          summary: out.summary ?? null,
          findings: out.findings as unknown as Json,
          tokens: out.tokens ?? null,
          finished_at: new Date().toISOString(),
        })
        .eq("id", stepId);
    }
    return out.findings;
  } catch (e) {
    if (stepId) {
      await svc
        .from("ts_run_steps")
        .update({ status: "failed", error: errMsg(e), finished_at: new Date().toISOString() })
        .eq("id", stepId);
    }
    throw e;
  }
}

function asVerified(value: unknown): VerifiedTermSheet | null {
  if (value && typeof value === "object" && (value as VerifiedTermSheet).clauses) {
    return value as VerifiedTermSheet;
  }
  return null;
}

// Persist the benchmarked clause rows + the sheet rollup. Clause cards become
// renderable here, before explanations land (the UI streams them in).
async function persistBenchmark(
  svc: Svc,
  sheetId: string,
  verified: VerifiedTermSheet,
  records: ClauseRecord[],
  priorTitle: string | null,
): Promise<void> {
  const rows = records.map((r) => ({
    term_sheet_id: sheetId,
    clause_key: r.clauseKey,
    clause_group: r.group,
    cell: r.cell as unknown as Json,
    normalized: r.normalized as unknown as Json,
    severity: r.severity,
    walk_away: r.walkAway,
    needs_review: r.needsReview,
  }));
  const { error } = await svc
    .from("term_sheet_clauses")
    .upsert(rows, { onConflict: "term_sheet_id,clause_key" });
  if (error) throw error;

  const summary = summarizeTermSheet(records);
  const meta = verified.meta;
  const title =
    priorTitle ??
    (meta.investorName && meta.companyName
      ? `${meta.investorName} to ${meta.companyName}`.slice(0, 160)
      : (meta.companyName ?? null));

  await svc
    .from("term_sheets")
    .update({
      title,
      summary: { ...summary, meta } as unknown as Json,
      injection_detected: verified.injectionDetected,
      norms_version: NORMS_VERSION,
      status: "ready",
      error: null,
    })
    .eq("id", sheetId);
}

function dealLineOf(sheet: SheetRow, verified: VerifiedTermSheet): string {
  const m = verified.meta;
  const parts = [
    m.companyName ? `Company: ${m.companyName}` : null,
    m.investorName ? `Investor: ${m.investorName}` : null,
    m.seriesLabel ? `Round: ${m.seriesLabel}` : null,
    m.roundSizeUsd ? `Round size: $${m.roundSizeUsd.toLocaleString("en-US")}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" | ") : (sheet.title ?? "Term sheet under review");
}

// Process one analysis run end to end. Idempotent + resumable; safe for the cron
// to re-invoke a stuck run (atomic fenced claim, the hardened dd pattern).
export async function runTermsRun(runId: string): Promise<void> {
  const svc = createServiceClient();

  const { data: run } = await svc
    .from("ts_runs")
    .select("id, status, kind, term_sheet_id, config")
    .eq("id", runId)
    .maybeSingle();
  if (!run) return;
  if (run.status === "succeeded" || run.status === "canceled") return;

  // Atomic fenced claim: one owner per run; stale 'running' owners can be taken
  // over after the stuck window; terminal writes are conditioned on OUR stamp.
  const claimStamp = new Date().toISOString();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();
  const { data: claimed } = await svc
    .from("ts_runs")
    .update({ status: "running", started_at: claimStamp, error: null })
    .eq("id", runId)
    .or(
      `status.in.(queued,failed),and(status.eq.running,started_at.lt."${stuckBefore}"),and(status.eq.running,started_at.is.null)`,
    )
    .select("id");
  if (!claimed?.length) return;

  const fail = async (message: string) => {
    await svc
      .from("ts_runs")
      .update({ status: "failed", error: message, finished_at: new Date().toISOString() })
      .eq("id", runId)
      .eq("started_at", claimStamp);
  };

  const { data: sheet } = await svc
    .from("term_sheets")
    .select(
      "id, title, status, document_markdown, clarity_document_id, parse_job_id, summary, user_id, fund_id, counter_to_term_sheet_id",
    )
    .eq("id", run.term_sheet_id)
    .maybeSingle();
  if (!sheet) {
    await fail("Term sheet not found.");
    return;
  }

  const { data: existingStepsEarly } = await svc
    .from("ts_run_steps")
    .select("id, step, status, findings")
    .eq("run_id", runId);
  const stepsEarly = new Map<string, StepRow>(
    ((existingStepsEarly ?? []) as StepRow[]).map((s) => [s.step, s]),
  );

  // ---- playbook pipeline --------------------------------------------------
  if (run.kind === "playbook") {
    try {
      const { data: clauseRows } = await svc
        .from("term_sheet_clauses")
        .select(
          "clause_key, clause_group, cell, normalized, severity, walk_away, explanation, rationale, needs_review",
        )
        .eq("term_sheet_id", sheet.id);
      const clauses = (clauseRows ?? []).map((c) => ({
        clauseKey: c.clause_key as ClauseKey,
        group: c.clause_group as never,
        cell: c.cell as never,
        normalized: (c.normalized as Record<string, unknown> | null) ?? null,
        severity: c.severity as never,
        walkAway: Boolean(c.walk_away),
        explanation: (c.explanation as string | null) ?? null,
        rationale: (c.rationale as string | null) ?? null,
        needsReview: Boolean(c.needs_review),
      }));
      if (clauses.length === 0) throw new Error("Run the analysis first.");

      const { data: sim } = await svc
        .from("term_simulations")
        .select("narrative_templates")
        .eq("term_sheet_id", sheet.id)
        .eq("kind", "waterfall_grid")
        .maybeSingle();
      const n = (sim?.narrative_templates ?? {}) as Record<string, unknown>;
      const simLines = [n.crossover, n.participationDelta, n.ratchetDelta, n.assumptions].filter(
        (x): x is string => typeof x === "string" && x.length > 0,
      );

      const meta = ((sheet.summary as { meta?: Record<string, unknown> } | null)?.meta ??
        {}) as Record<string, unknown>;
      const dealLine =
        [
          typeof meta.companyName === "string" ? `Company: ${meta.companyName}` : null,
          typeof meta.investorName === "string" ? `Investor: ${meta.investorName}` : null,
          typeof meta.seriesLabel === "string" ? `Round: ${meta.seriesLabel}` : null,
        ]
          .filter(Boolean)
          .join(" | ") ||
        (sheet.title ?? "Term sheet under negotiation");

      const playbook = await executePlaybook({
        clauses,
        dealLine,
        simLines,
        io: { runStep: (step, title, fn) => runStep(svc, runId, stepsEarly, step, title, fn) },
      });
      await svc
        .from("ts_runs")
        .update({
          status: "succeeded",
          report: { playbook } as unknown as Json,
          finished_at: new Date().toISOString(),
        })
        .eq("id", runId)
        .eq("started_at", claimStamp);
    } catch (e) {
      console.error("[terms] playbook run failed:", e);
      await fail(errMsg(e));
    }
    return;
  }

  // ---- draft pipeline ----------------------------------------------------
  if (run.kind === "draft") {
    try {
      const config = (run.config ?? {}) as { seeds?: DraftSeeds };
      let counter:
        | { clauseKey: ClauseKey; normalized: Record<string, unknown> | null; severity: string }[]
        | null = null;
      let counterTitle: string | null = null;
      if (sheet.counter_to_term_sheet_id) {
        const { data: counterSheet } = await svc
          .from("term_sheets")
          .select("title")
          .eq("id", sheet.counter_to_term_sheet_id)
          .maybeSingle();
        counterTitle = counterSheet?.title ?? null;
        const { data: counterClauses } = await svc
          .from("term_sheet_clauses")
          .select("clause_key, normalized, severity")
          .eq("term_sheet_id", sheet.counter_to_term_sheet_id);
        counter = (counterClauses ?? []).map((c) => ({
          clauseKey: c.clause_key as ClauseKey,
          normalized: (c.normalized as Record<string, unknown> | null) ?? null,
          severity: c.severity as string,
        }));
      }
      // The issuing scope's thesis, as one grounding line (best-effort).
      let thesisLine: string | null = null;
      const thesisQuery = sheet.fund_id
        ? svc.from("theses").select("fields").eq("fund_id", sheet.fund_id).maybeSingle()
        : sheet.user_id
          ? svc
              .from("theses")
              .select("fields")
              .eq("user_id", sheet.user_id)
              .is("fund_id", null)
              .maybeSingle()
          : null;
      if (thesisQuery) {
        const { data: thesis } = await thesisQuery;
        if (thesis?.fields)
          thesisLine = `Fund thesis (verified): ${JSON.stringify(thesis.fields).slice(0, 1500)}`;
      }

      await executeDraft({
        svc,
        sheetId: sheet.id,
        counter,
        counterTitle,
        seeds: config.seeds ?? {},
        thesisLine,
        io: {
          runStep: (step, title, fn) => runStep(svc, runId, stepsEarly, step, title, fn),
        },
      });
      await svc
        .from("ts_runs")
        .update({ status: "succeeded", finished_at: new Date().toISOString() })
        .eq("id", runId)
        .eq("started_at", claimStamp);
    } catch (e) {
      console.error("[terms] draft run failed:", e);
      await fail(errMsg(e));
    }
    return;
  }

  const markdown = await loadMarkdown(svc, sheet as SheetRow);
  if (!markdown) {
    if (sheet.parse_job_id) {
      // Document still parsing: hand the run back to the queue; the cron's parse
      // sweep re-kicks it once the markdown lands.
      await svc
        .from("ts_runs")
        .update({ status: "queued", started_at: null })
        .eq("id", runId)
        .eq("started_at", claimStamp);
      return;
    }
    await fail("The document has no readable text.");
    await svc
      .from("term_sheets")
      .update({ status: "failed", error: "The document has no readable text." })
      .eq("id", sheet.id);
    return;
  }

  const stepsByKey = stepsEarly;

  try {
    // 1. Extract + verify (+ core-clause self-consistency vote), resumable.
    const verified = await runStep<VerifiedTermSheet>(
      svc,
      runId,
      stepsByKey,
      "extract",
      "Clause extraction",
      async () => {
        const { verified, passCount } = await extractTermSheet(markdown);
        const found = Object.values(verified.clauses).filter(
          (c) => c.cell.status !== "missing",
        ).length;
        return {
          findings: verified,
          summary: `${found} of 25 clauses read from the document (${passCount} verification passes).`,
        };
      },
      asVerified,
    );

    // 2. Benchmark (pure code) + persist clause rows; the sheet turns 'ready'.
    const records = await runStep<ClauseRecord[]>(
      svc,
      runId,
      stepsByKey,
      "benchmark",
      "Market benchmarking",
      async () => {
        const records = benchmarkTermSheet(verified);
        await persistBenchmark(svc, sheet.id, verified, records, sheet.title);
        const summary = summarizeTermSheet(records);
        return {
          findings: records,
          summary: `${summary.flags.red_flag} red flag(s), ${summary.flags.caution} to negotiate, ${summary.flags.info} worth knowing.`,
        };
      },
      // Benchmark is cheap and persistence must happen, so never reuse: re-run.
    );

    const dealLine = dealLineOf(sheet as SheetRow, verified);

    // 3. Explanations per group (parallel, bounded).
    const limit = pLimit(EXPLAIN_CONCURRENCY);
    const groups: ClauseGroup[] = ["economics", "control", "other"];
    await Promise.all(
      groups.map((group) =>
        limit(() =>
          runStep(
            svc,
            runId,
            stepsByKey,
            `explain_${group}`,
            `Plain-English briefing (${group})`,
            async () => {
              const { explanations, tokens } = await explainGroup(group, records, dealLine);
              for (const e of explanations) {
                await svc
                  .from("term_sheet_clauses")
                  .update({ explanation: e.explanation })
                  .eq("term_sheet_id", sheet.id)
                  .eq("clause_key", e.clauseKey);
              }
              return {
                findings: explanations,
                summary: `${explanations.length} clause(s) explained.`,
                tokens,
              };
            },
          ),
        ),
      ),
    );

    // 4. Adversarial critic: may only RAISE needs_review flags.
    await runStep(svc, runId, stepsByKey, "critic", "Adversarial second read", async () => {
      const { critic, text, tokens } = await criticTermSheet({
        records,
        dealLine,
        documentMarkdown: markdown,
      });
      const challenged = (critic?.challenges ?? []).filter((c) =>
        records.some((r) => r.clauseKey === c.clauseKey),
      );
      for (const c of challenged) {
        await svc
          .from("term_sheet_clauses")
          .update({ needs_review: true })
          .eq("term_sheet_id", sheet.id)
          .eq("clause_key", c.clauseKey);
      }
      await svc
        .from("ts_runs")
        .update({
          report: { critic, criticText: text } as unknown as Json,
        })
        .eq("id", runId)
        .eq("started_at", claimStamp);
      return {
        findings: { challenged: challenged.map((c) => c.clauseKey) },
        summary: challenged.length
          ? `${challenged.length} reading(s) flagged for a second look.`
          : "Second read found no misreads.",
        tokens,
      };
    });

    await svc
      .from("ts_runs")
      .update({ status: "succeeded", finished_at: new Date().toISOString() })
      .eq("id", runId)
      .eq("started_at", claimStamp);
  } catch (e) {
    console.error("[terms] run failed:", e);
    await fail(errMsg(e));
  }
}

// ---------------------------------------------------------------------------
// Cron safety net: poll LlamaParse jobs, then drain queued + stuck runs.
// ---------------------------------------------------------------------------

const TERM_SHEET_PARSE_LIMIT = 5;

export async function pollTermSheetParses(
  max = TERM_SHEET_PARSE_LIMIT,
): Promise<{ parsed: string[] }> {
  const svc = createServiceClient();
  const { data: parsing } = await svc
    .from("term_sheets")
    .select("id, parse_job_id")
    .not("parse_job_id", "is", null)
    .is("document_markdown", null)
    .eq("status", "processing")
    .limit(max);

  const parsed: string[] = [];
  for (const sheet of parsing ?? []) {
    if (!sheet.parse_job_id) continue;
    try {
      const status = await getParseStatus(sheet.parse_job_id);
      if (status === "SUCCESS") {
        const markdown = await getParseMarkdown(sheet.parse_job_id);
        await svc.from("term_sheets").update({ document_markdown: markdown }).eq("id", sheet.id);
        await ensureAnalysisRun(svc, sheet.id);
        parsed.push(sheet.id);
      } else if (status === "ERROR" || status === "CANCELED") {
        await svc
          .from("term_sheets")
          .update({ status: "failed", error: "The document could not be parsed." })
          .eq("id", sheet.id);
      }
    } catch (e) {
      console.error("[terms] parse poll failed for", sheet.id, e);
    }
  }
  return { parsed };
}

// Idempotent: the partial unique index on (term_sheet_id, kind) for active runs
// turns a duplicate insert into a 23505 we treat as "already queued".
export async function ensureAnalysisRun(svc: Svc, termSheetId: string): Promise<string | null> {
  const { data: active } = await svc
    .from("ts_runs")
    .select("id")
    .eq("term_sheet_id", termSheetId)
    .eq("kind", "analysis")
    .in("status", ["queued", "running"])
    .maybeSingle();
  if (active) return active.id;
  const { data, error } = await svc
    .from("ts_runs")
    .insert({ term_sheet_id: termSheetId, kind: "analysis", status: "queued" })
    .select("id")
    .maybeSingle();
  if (error && error.code !== "23505") throw error;
  return data?.id ?? null;
}

export async function processPendingTermsRuns(maxRuns = 2): Promise<{ processed: string[] }> {
  const svc = createServiceClient();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();

  const { data: queued } = await svc
    .from("ts_runs")
    .select("id")
    .eq("status", "queued")
    .limit(maxRuns);
  const { data: stuck } = await svc
    .from("ts_runs")
    .select("id")
    .eq("status", "running")
    .lt("started_at", stuckBefore)
    .limit(maxRuns);

  const ids = [...new Set([...(queued ?? []), ...(stuck ?? [])].map((r) => r.id))].slice(
    0,
    maxRuns,
  );
  for (const id of ids) {
    await runTermsRun(id).catch((e) => console.error("[cron/terms] run failed", id, e));
  }
  return { processed: ids };
}
