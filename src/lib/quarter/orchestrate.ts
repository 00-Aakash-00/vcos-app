// The deterministic Quarter Close orchestrator (clone of terms/orchestrate.ts
// with the hardened claim semantics): control flow is code, every stage
// writes a qc_run_steps row as live progress + audit trail, succeeded steps
// are reused on re-kick, attempt caps park runaway runs, and the cron is the
// safety net for parses and stuck runs.
//
// Run kinds:
//   register  (per LPA / side-letter document) -> extract -> persist proposals
//   statement (per admin statement document)   -> read lines -> persist
//   assemble  (per fund + quarter)             -> gate -> math -> reconcile
//                                                 (tear sheets + letter land
//                                                  in later build steps)

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import pLimit from "p-limit";
import { getParseMarkdown, getParseStatus, startParseJob } from "@/lib/inbound/llamaparse";
import type { Database, Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { extractFundTerms } from "./extract";
import { buildFeeWindows, runFundMath } from "./fund-math";
import { buildLetter, type LetterContext } from "./letter";
import { LPA_NORMS_VERSION, type NormalizedTerms, TERM_DEFS, type TermKey } from "./lpa-norms";
import { applyRegisterPolicy, missingMathTerms, type RegisterEntryFacts } from "./policy";
import { RECON_TOLERANCE_USD, reconcile, type StatementLineForRecon } from "./reconcile";
import { performanceTable } from "./render";
import { extractStatementLines, matchStatementLps } from "./statement";
import { buildTearSheet, type TearSheetSeries } from "./tearsheet";
import type { FundMathInput, FundMathOutput } from "./types";

const STUCK_AFTER_MS = 10 * 60 * 1000;
export const MAX_ATTEMPTS = 3;
const QUARTER_PARSE_LIMIT = 1; // LlamaParse account budget: Flow 3 + Pulse 2
const TEAR_CONCURRENCY = 5;

const periodProse = (periodEnd: string): string => {
  const [y, m] = periodEnd.split("-").map(Number);
  const q = ["first", "second", "third", "fourth"][Math.ceil(m / 3) - 1] ?? "fourth";
  return `the ${q} quarter of ${y}`;
};
const periodLabel = (periodEnd: string): string => {
  const [y, m] = periodEnd.split("-").map(Number);
  return `Q${Math.ceil(m / 3)} ${y}`;
};

type Svc = SupabaseClient<Database>;

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const STATEMENT_PARSE_INSTRUCTION =
  "This is a fund administrator capital-account statement. Reproduce every table as a markdown table, one row per line, keeping limited partner names, field labels, and dollar amounts on the same row. Do not summarize.";
const LEGAL_PARSE_INSTRUCTION =
  "This is a fund legal document (limited partnership agreement or side letter). Reproduce headings, section numbers, and fee tables faithfully as markdown. Do not summarize.";

// ---------------------------------------------------------------------------
// Step runner (the ts_run_steps convention)
// ---------------------------------------------------------------------------

type StepRow = { id: string; step: string; status: string; findings: unknown };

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
      .from("qc_run_steps")
      .update({ status: "running", title, started_at: startedAt, error: null })
      .eq("id", stepId);
  } else {
    const { data } = await svc
      .from("qc_run_steps")
      .insert({ run_id: runId, step, title, status: "running", started_at: startedAt })
      .select("id")
      .maybeSingle();
    stepId = data?.id ?? null;
  }
  try {
    const out = await fn();
    if (stepId) {
      await svc
        .from("qc_run_steps")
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
        .from("qc_run_steps")
        .update({ status: "failed", error: errMsg(e), finished_at: new Date().toISOString() })
        .eq("id", stepId);
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Register pipeline (per LPA / side-letter document)
// ---------------------------------------------------------------------------

/** Fund-level keys that get an EXPLICIT absent row when an LPA does not
 *  address them (dependent math stays disabled until confirmed-absent). */
const EXPLICIT_ABSENT_KEYS: TermKey[] = [
  "management_fee_rate",
  "management_fee_step_down",
  "carried_interest_rate",
  "preferred_return_hurdle",
  "waterfall_type",
  "clawback",
  "recycling",
  "investment_period",
  "fund_term",
  "key_man_provision",
  "reporting_obligations",
];

async function runRegisterPipeline(
  svc: Svc,
  runId: string,
  steps: Map<string, StepRow>,
  doc: { id: string; qc_fund_id: string; kind: string; lp_id: string | null; markdown: string },
): Promise<void> {
  const mode = doc.kind === "side_letter" ? ("side_letter" as const) : ("lpa" as const);

  const extraction = await runStep(
    svc,
    runId,
    steps,
    "extract",
    mode === "lpa" ? "Reading the agreement" : "Reading the side letter",
    async () => {
      const result = await extractFundTerms(doc.markdown, mode);
      const found = result.terms.filter((t) => t.cell.status !== "missing").length;
      return {
        findings: result,
        summary: `${found} term(s) read (${result.passCount} verification passes).`,
      };
    },
    (f) =>
      f && typeof f === "object" && Array.isArray((f as { terms?: unknown }).terms)
        ? (f as Awaited<ReturnType<typeof extractFundTerms>>)
        : null,
  );

  await runStep(
    svc,
    runId,
    steps,
    "persist_register",
    "Queueing for your confirmation",
    async () => {
      const lpId = mode === "side_letter" ? doc.lp_id : null;
      const facts: RegisterEntryFacts[] = extraction.terms.map((t) => ({
        termKey: t.key,
        lpId,
        voteCount: t.voteCount,
        passCount: t.passCount,
        grounded: t.cell.evidence !== null,
        severity: t.severity,
      }));

      let queued = 0;
      for (const t of extraction.terms) {
        const isFound = t.cell.status !== "missing";
        if (!isFound && mode === "side_letter") continue; // absence is the norm there
        if (!isFound && !EXPLICIT_ABSENT_KEYS.includes(t.key)) continue;

        const decision = applyRegisterPolicy(
          facts.find((f) => f.termKey === t.key) ?? {
            termKey: t.key,
            lpId,
            voteCount: t.voteCount,
            passCount: t.passCount,
            grounded: t.cell.evidence !== null,
            severity: t.severity,
          },
          facts,
        );

        // Upsert by (fund, key, lp): re-running a register pipeline refreshes
        // PROPOSED rows but never touches a confirmed or rejected row.
        let existingQuery = svc
          .from("qc_terms")
          .select("id, status")
          .eq("qc_fund_id", doc.qc_fund_id)
          .eq("term_key", t.key);
        existingQuery =
          lpId === null ? existingQuery.is("lp_id", null) : existingQuery.eq("lp_id", lpId);
        const { data: existingRow } = await existingQuery.maybeSingle();
        if (existingRow && existingRow.status !== "proposed") continue;

        const row = {
          qc_fund_id: doc.qc_fund_id,
          lp_id: lpId,
          term_key: t.key,
          source_document_id: doc.id,
          cell: {
            value: t.cell.value,
            status: t.cell.status,
            confidence: t.cell.confidence,
            evidence: t.cell.evidence,
            sourceRef: t.cell.sourceRef,
          } as unknown as Json,
          normalized: t.normalized as unknown as Json,
          severity: t.severity,
          vote_count: t.voteCount,
          pass_count: t.passCount,
          needs_review: true,
          review_reason: decision.reviewReason,
          status: "proposed" as const,
          norms_version: LPA_NORMS_VERSION,
        };
        if (existingRow) {
          await svc.from("qc_terms").update(row).eq("id", existingRow.id);
        } else {
          const { error } = await svc.from("qc_terms").insert(row);
          if (error && error.code !== "23505") throw error;
        }
        queued++;
      }
      return {
        findings: { queued, injectionDetected: extraction.injectionDetected },
        summary: `${queued} register entr${queued === 1 ? "y" : "ies"} waiting for your confirmation.`,
      };
    },
  );
}

// ---------------------------------------------------------------------------
// Statement pipeline (per admin statement document)
// ---------------------------------------------------------------------------

async function runStatementPipeline(
  svc: Svc,
  runId: string,
  steps: Map<string, StepRow>,
  doc: { id: string; qc_fund_id: string; period_end: string | null; markdown: string },
): Promise<void> {
  if (!doc.period_end) throw new Error("The statement has no period end.");

  const extraction = await runStep(
    svc,
    runId,
    steps,
    "read_lines",
    "Reading the administrator's statement",
    async () => {
      const { lines, passCount } = await extractStatementLines(doc.markdown);
      const { data: roster } = await svc
        .from("qc_lps")
        .select("id, name")
        .eq("qc_fund_id", doc.qc_fund_id);
      const matched = matchStatementLps(lines, roster ?? []);
      return {
        findings: { lines: matched, passCount },
        summary: `${matched.length} line(s) read; ${matched.filter((l) => l.lpId === null).length} unmatched name(s).`,
      };
    },
    (f) =>
      f && typeof f === "object" && Array.isArray((f as { lines?: unknown }).lines)
        ? (f as { lines: ReturnType<typeof matchStatementLps>; passCount: number })
        : null,
  );

  await runStep(svc, runId, steps, "persist_lines", "Filing the statement lines", async () => {
    let saved = 0;
    for (const line of extraction.lines) {
      const row = {
        document_id: doc.id,
        lp_id: line.lpId,
        lp_name_raw: line.lpNameRaw,
        period_end: doc.period_end as string,
        field: line.field,
        label_raw: line.labelRaw,
        value_usd: line.valueUsd,
        evidence: line.evidence,
        grounded: line.grounded,
        needs_review: line.needsReview,
      };
      const { error } = await svc
        .from("qc_statement_lines")
        .upsert(row, { onConflict: "document_id,lp_id,field,label_raw", ignoreDuplicates: false });
      if (error && error.code !== "23505") throw error;
      saved++;
    }
    return { findings: { saved }, summary: `${saved} line(s) on file.` };
  });
}

// ---------------------------------------------------------------------------
// Assemble pipeline (gate -> math -> reconcile)
// ---------------------------------------------------------------------------

interface ConfirmedTerm<K extends TermKey = TermKey> {
  key: K;
  lpId: string | null;
  normalized: NormalizedTerms[K] | null;
}

async function loadConfirmedTerms(svc: Svc, qcFundId: string): Promise<ConfirmedTerm[]> {
  const { data } = await svc
    .from("qc_terms")
    .select("term_key, lp_id, normalized")
    .eq("qc_fund_id", qcFundId)
    .eq("status", "confirmed");
  return (data ?? []).map((t) => ({
    key: t.term_key as TermKey,
    lpId: t.lp_id,
    normalized: t.normalized as never,
  }));
}

function fundLevel<K extends TermKey>(terms: ConfirmedTerm[], key: K): NormalizedTerms[K] | null {
  const hit = terms.find((t) => t.key === key && t.lpId === null);
  return (hit?.normalized as NormalizedTerms[K] | null) ?? null;
}

export interface AssembleBlocker {
  code: string;
  message: string;
}

/** The pre-flight gate, shared by the server action (UX) and the orchestrator
 *  step (the boundary). Returns plain-English blockers. */
export async function assembleBlockers(
  svc: Svc,
  qcFundId: string,
  periodEnd: string,
): Promise<AssembleBlocker[]> {
  const blockers: AssembleBlocker[] = [];
  const terms = await loadConfirmedTerms(svc, qcFundId);
  const confirmedKeys = terms.filter((t) => t.lpId === null).map((t) => t.key);
  for (const key of missingMathTerms(confirmedKeys)) {
    blockers.push({
      code: `term_unconfirmed:${key}`,
      message: `${TERM_DEFS[key].label} is not confirmed in the register.`,
    });
  }
  const waterfall = fundLevel(terms, "waterfall_type");
  if (waterfall && waterfall.kind !== "european") {
    blockers.push({
      code: "waterfall_not_modeled",
      message:
        "This fund's waterfall is deal-by-deal. Quarter Close records it but does not compute carry for it; the administrator's carry figures stand.",
    });
  }
  const [{ data: lps }, { data: positions }] = await Promise.all([
    svc.from("qc_lps").select("id").eq("qc_fund_id", qcFundId).limit(1),
    svc.from("qc_positions").select("id, name, status").eq("qc_fund_id", qcFundId),
  ]);
  if (!lps?.length) blockers.push({ code: "no_lps", message: "The LP roster is empty." });

  const active = (positions ?? []).filter((p) => p.status === "active");
  if (active.length > 0) {
    const { data: marks } = await svc
      .from("qc_marks")
      .select("position_id")
      .eq("period_end", periodEnd)
      .eq("superseded", false)
      .in(
        "position_id",
        active.map((p) => p.id),
      );
    const marked = new Set((marks ?? []).map((m) => m.position_id));
    const unmarked = active.filter((p) => !marked.has(p.id));
    if (unmarked.length > 0) {
      blockers.push({
        code: "marks_missing",
        message: `${unmarked.length} position(s) have no mark for this quarter: ${unmarked
          .map((p) => p.name)
          .slice(0, 6)
          .join(", ")}${unmarked.length > 6 ? "..." : ""}.`,
      });
    }
  }
  return blockers;
}

async function buildMathInput(
  svc: Svc,
  qcFundId: string,
  periodEnd: string,
): Promise<FundMathInput> {
  const { data: vehicle } = await svc
    .from("qc_funds")
    .select("first_close_date, investment_period_end")
    .eq("id", qcFundId)
    .single();
  const terms = await loadConfirmedTerms(svc, qcFundId);

  const fee = fundLevel(terms, "management_fee_rate");
  const carry = fundLevel(terms, "carried_interest_rate");
  const waterfall = fundLevel(terms, "waterfall_type");
  if (!fee || !carry || !waterfall)
    throw new Error("Confirmed economics are missing from the register.");
  if (waterfall.kind !== "european") throw new Error("Only the whole-fund waterfall is computed.");

  const step = fundLevel(terms, "management_fee_step_down");
  const ip = fundLevel(terms, "investment_period");
  // Resolve the step-down anchor: an explicit date in the schedule, the
  // vehicle's investment_period_end, or first close + the confirmed period.
  let stepDown: {
    lastDayOfPriorBasis: string;
    annualPct: number;
    basis: "committed" | "invested" | "net_invested";
  } | null = null;
  if (step && step.schedule.length > 0) {
    // The OPERATIVE step-down is the first reduction onto an invested basis
    // (the post-investment-period tier the math consumes), not a base
    // committed tier the model may include as a leading entry.
    const first =
      step.schedule.find((s) => s.basis === "invested" || s.basis === "net_invested") ??
      step.schedule[0];
    let anchor: string | null =
      first.from === "investment_period_end"
        ? (vehicle?.investment_period_end ?? null)
        : first.from;
    if (!anchor && first.from === "investment_period_end" && ip && vehicle?.first_close_date) {
      const d = new Date(`${vehicle.first_close_date}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + Math.round(ip.years * 12));
      anchor = d.toISOString().slice(0, 10);
    }
    if (!anchor)
      throw new Error(
        "The fee step-down is anchored to the investment period end, which is not on file.",
      );
    if (first.basis === "nav") throw new Error("A NAV fee basis is not computed in v1.");
    stepDown = { lastDayOfPriorBasis: anchor, annualPct: first.pct, basis: first.basis };
  }
  if (fee.basis === "nav") throw new Error("A NAV fee basis is not computed in v1.");

  const hurdle = fundLevel(terms, "preferred_return_hurdle");
  const catchUp = fundLevel(terms, "gp_catch_up");
  const recycling = fundLevel(terms, "recycling");

  const { data: lps } = await svc
    .from("qc_lps")
    .select("id, name, kind, committed_usd")
    .eq("qc_fund_id", qcFundId);
  const overrides = new Map<string, number>();
  for (const t of terms) {
    if (t.key === "side_letter_fee_break" && t.lpId) {
      const n = t.normalized as NormalizedTerms["side_letter_fee_break"] | null;
      if (n?.mgmtPctOverride !== null && n?.mgmtPctOverride !== undefined)
        overrides.set(t.lpId, n.mgmtPctOverride);
    }
  }

  const { data: flows } = await svc
    .from("qc_lp_flows")
    .select("lp_id, kind, amount_usd, flow_date, qc_lps!inner(qc_fund_id)")
    .eq("qc_lps.qc_fund_id", qcFundId);

  const { data: positions } = await svc
    .from("qc_positions")
    .select("id, name, qc_position_events ( kind, amount_usd, cost_relieved_usd, event_date )")
    .eq("qc_fund_id", qcFundId);
  const { data: marks } = await svc
    .from("qc_marks")
    .select("position_id, value_usd")
    .eq("period_end", periodEnd)
    .eq("superseded", false);
  const markByPos = new Map((marks ?? []).map((m) => [m.position_id, Number(m.value_usd)]));

  return {
    periodEnd,
    fund: {
      firstCloseDate: vehicle?.first_close_date ?? "",
      feeWindows: buildFeeWindows({
        firstCloseDate: vehicle?.first_close_date ?? "",
        baseAnnualPct: fee.pct,
        baseBasis: fee.basis,
        stepDown,
      }),
      carry: {
        pct: carry.pct,
        hurdlePct: hurdle?.pct ?? null,
        // 'cumulative' hurdles compound; v1 maps them to annual compounding.
        compounding: hurdle?.compounding === "none" ? "none" : "annual",
        waterfall: "european",
        catchUpPct: catchUp?.present ? (catchUp.pct ?? 100) : null,
      },
      recyclingCapPct: recycling?.permitted ? recycling.capPctOfCommitments : null,
    },
    lps: (lps ?? []).map((l) => ({
      lpId: l.id,
      name: l.name,
      committedUsd: Number(l.committed_usd),
      feePctOverride: l.kind === "gp_commit" ? null : (overrides.get(l.id) ?? null),
      feeExempt: l.kind === "gp_commit",
      carryExempt: l.kind === "gp_commit",
    })),
    flows: (flows ?? []).map((f) => ({
      lpId: f.lp_id,
      kind: f.kind as "call" | "distribution" | "recallable_distribution",
      amountUsd: Number(f.amount_usd),
      date: f.flow_date,
    })),
    positions: (positions ?? []).map((p) => ({
      positionId: p.id,
      name: p.name,
      events: (
        (p.qc_position_events ?? []) as {
          kind: string;
          amount_usd: number;
          cost_relieved_usd: number | null;
          event_date: string;
        }[]
      ).map((e) => ({
        kind: e.kind as "investment" | "follow_on" | "proceeds" | "write_off",
        amountUsd: Number(e.amount_usd),
        costRelievedUsd: e.cost_relieved_usd === null ? null : Number(e.cost_relieved_usd),
        date: e.event_date,
      })),
      markUsd: markByPos.get(p.id) ?? null,
    })),
  };
}

async function runAssemblePipeline(
  svc: Svc,
  runId: string,
  steps: Map<string, StepRow>,
  run: { qc_fund_id: string; period_end: string },
  claimStamp: string,
): Promise<void> {
  // 1. The gate re-checks at claim time (the action check is UX; this is the boundary).
  await runStep(svc, runId, steps, "gate", "Checking the inputs", async () => {
    const blockers = await assembleBlockers(svc, run.qc_fund_id, run.period_end);
    if (blockers.length > 0) {
      throw new Error(blockers.map((b) => b.message).join(" "));
    }
    return {
      findings: { clear: true },
      summary: "Register confirmed, marks entered, roster on file.",
    };
  });

  // 2. Deterministic fund math in E2B (fingerprint short-circuit).
  const input = await buildMathInput(svc, run.qc_fund_id, run.period_end);
  const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");

  const { data: priorRun } = await svc
    .from("qc_runs")
    .select("id, report")
    .eq("qc_fund_id", run.qc_fund_id)
    .eq("kind", "assemble")
    .eq("period_end", run.period_end)
    .eq("status", "succeeded")
    .eq("inputs_fingerprint", fingerprint)
    .neq("id", runId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const math = await runStep<FundMathOutput>(
    svc,
    runId,
    steps,
    "math",
    "Fund arithmetic, computed in code",
    async () => {
      if (priorRun?.report) {
        const prior = (priorRun.report as { math?: FundMathOutput }).math;
        if (prior) {
          return {
            findings: prior,
            summary: "Inputs unchanged since the last assembly; figures carried over.",
          };
        }
      }
      const out = await runFundMath(input);
      const failed = out.checks.filter((c) => !c.pass);
      if (failed.length > 0) {
        throw new Error(
          `The arithmetic checks failed: ${failed.map((c) => `${c.key} (${c.detail})`).join("; ")}`,
        );
      }
      return {
        findings: out,
        summary: `TVPI ${out.audit.tvpi ?? "n/a"}, NAV ${out.audit.nav ?? "n/a"}, every identity check green.`,
      };
    },
    (f) =>
      f && typeof f === "object" && (f as FundMathOutput).fund ? (f as FundMathOutput) : null,
  );

  await svc
    .from("qc_runs")
    .update({ inputs_fingerprint: fingerprint, report: { math } as unknown as Json })
    .eq("id", runId)
    .eq("started_at", claimStamp);

  // 3. Reconciliation against the administrator's statement (pure code).
  await runStep(svc, runId, steps, "reconcile", "The check against the administrator", async () => {
    const { data: stmtDoc } = await svc
      .from("qc_documents")
      .select("id")
      .eq("qc_fund_id", run.qc_fund_id)
      .eq("kind", "admin_statement")
      .eq("period_end", run.period_end)
      .eq("parse_status", "parsed")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!stmtDoc) {
      return {
        findings: { count: 0, statement: false },
        summary:
          "No administrator statement on file for this quarter; the pack assembles without the tie-out.",
      };
    }
    const { data: lineRows } = await svc
      .from("qc_statement_lines")
      .select("lp_id, lp_name_raw, field, label_raw, value_usd, evidence, grounded, needs_review")
      .eq("document_id", stmtDoc.id);
    const lines: StatementLineForRecon[] = (lineRows ?? []).map((l) => ({
      lpId: l.lp_id,
      lpNameRaw: l.lp_name_raw,
      field: l.field as StatementLineForRecon["field"],
      labelRaw: l.label_raw,
      valueUsd: Number(l.value_usd),
      grounded: l.grounded,
      needsReview: l.needs_review,
    }));
    const findings = reconcile({ perLp: math.perLp, lines, toleranceUsd: RECON_TOLERANCE_USD });

    for (const f of findings) {
      const { error } = await svc.from("qc_discrepancies").insert({
        run_id: runId,
        lp_id: f.lpId,
        code: f.code,
        computed_usd: f.computedUsd,
        statement_usd: f.statementUsd,
        delta_usd: f.deltaUsd,
        detail: f.detail,
      });
      if (error) throw error;
    }
    const apart = findings.filter((f) => f.deltaUsd !== null).length;
    return {
      findings: { count: findings.length, statement: true },
      summary:
        findings.length === 0
          ? "Every figure ties out against the administrator's statement."
          : `${findings.length} item(s) need a look (${apart} with a dollar difference).`,
    };
  });

  // 4. Per-company tear sheets (parallel, read-only over confirmed Pulse data).
  await runTearSheets(svc, runId, steps, run, math);

  // 5. The LP letter: single writer over the computed tables + tear-sheet
  //    findings + confirmed register, audited, with a template fallback.
  await runStep(svc, runId, steps, "letter", "Drafting the letter", async () => {
    const { count: openCount } = await svc
      .from("qc_discrepancies")
      .select("id", { count: "exact", head: true })
      .eq("run_id", runId)
      .eq("status", "open");
    const hasOpen = (openCount ?? 0) > 0;

    const { data: vehicle } = await svc
      .from("qc_funds")
      .select("name, gp_entity_name, style_notes")
      .eq("id", run.qc_fund_id)
      .single();
    const { data: sheets } = await svc
      .from("qc_tear_sheets")
      .select("position_id, prose_markdown, used_template, qc_positions ( name )")
      .eq("run_id", runId);
    // Only the tear sheets backed by REAL confirmed data (not the deterministic
    // "no confirmed data" stub) contribute a portfolio line to the letter, so
    // the letter never repeats "no confirmed founder data" once per company.
    const companyLines = (sheets ?? [])
      .filter((s) => !s.used_template)
      .map((s) => {
        const name =
          (s.qc_positions as unknown as { name: string } | null)?.name ?? "A portfolio company";
        const firstPara = (s.prose_markdown ?? "")
          .split("\n")
          .find((l) => l.trim() && !l.startsWith("#") && !l.startsWith("|"));
        return firstPara ? `${name}: ${firstPara.trim()}` : null;
      })
      .filter((l): l is string => l !== null);
    const styleNotes = Array.isArray((vehicle?.style_notes as { tone?: unknown } | null)?.tone)
      ? ((vehicle?.style_notes as { tone: string[] }).tone ?? [])
      : [];

    const ctx: LetterContext = {
      fundName: vehicle?.name ?? "the Fund",
      gpEntityName: vehicle?.gp_entity_name ?? null,
      periodLabel: periodProse(run.period_end),
      auditRef: math.audit,
      values: [
        math.fund.paidIn,
        math.fund.distributions,
        math.fund.nav,
        math.fund.feeCum,
        math.fund.carryAccrual,
        ...(math.fund.dpi !== null ? [math.fund.dpi] : []),
        ...(math.fund.tvpi !== null ? [math.fund.tvpi] : []),
        ...(math.fund.rvpi !== null ? [math.fund.rvpi] : []),
        ...(math.fund.netIrrPct !== null ? [math.fund.netIrrPct] : []),
      ],
      performanceTable: performanceTable(math),
      companyLines,
      styleNotes,
      hasOpenDiscrepancies: hasOpen,
    };
    const letter = await buildLetter(ctx);
    await svc.from("qc_letters").upsert(
      {
        run_id: runId,
        status: "drafted",
        draft_markdown: letter.markdown,
        skeptic: { note: letter.skeptic } as unknown as Json,
        citation_audit: letter.citationAudit as unknown as Json,
        numeral_audit: letter.numeralAudit as unknown as Json,
        used_template: letter.usedTemplate,
      },
      { onConflict: "run_id" },
    );
    return {
      findings: { usedTemplate: letter.usedTemplate },
      summary: letter.usedTemplate
        ? "Drafted from the template (the long-form draft did not pass the numeral audit)."
        : "Drafted in your voice; every figure ties to the tables.",
    };
  });

  await svc
    .from("qc_runs")
    .update({ status: "succeeded", finished_at: new Date().toISOString() })
    .eq("id", runId)
    .eq("started_at", claimStamp);
}

// Per-position tear sheets: parallel, bounded, each fence-claimed via its own
// qc_tear_sheets row. The writer sees only confirmed Pulse data (the brief.ts
// doctrine); an unlinked position or one with no confirmed in-quarter data
// gets the deterministic stub.
async function runTearSheets(
  svc: Svc,
  runId: string,
  steps: Map<string, StepRow>,
  run: { qc_fund_id: string; period_end: string },
  math: FundMathOutput,
): Promise<void> {
  const { data: positions } = await svc
    .from("qc_positions")
    .select("id, name, security, pulse_company_id, status")
    .eq("qc_fund_id", run.qc_fund_id);
  const active = (positions ?? []).filter((p) => p.status !== "written_off");

  const limit = pLimit(TEAR_CONCURRENCY);
  await Promise.all(
    active.map((p) =>
      limit(() =>
        runStep(svc, runId, steps, `tear_${p.id}`, `Tear sheet: ${p.name}`, async () => {
          const econ = math.perPosition.find((m) => m.positionId === p.id);
          const economics = {
            cost: econ?.cost ?? 0,
            realized: econ?.realized ?? 0,
            fmv: econ?.fmv ?? 0,
            moic: econ?.moic ?? null,
          };

          // Confirmed Pulse data only (never raw founder text).
          let ledger: TearSheetSeries[] = [];
          let evidence: { quote: string; asOf: string }[] = [];
          if (p.pulse_company_id) {
            const { data: ledgerRows } = await svc
              .from("pulse_ledger")
              .select("metric_key, value, unit, as_of")
              .eq("pulse_company_id", p.pulse_company_id)
              .order("as_of", { ascending: true });
            const byMetric = new Map<
              string,
              {
                label: string;
                unit: string;
                points: { asOf: string; value: number; unit: string }[];
              }
            >();
            for (const r of ledgerRows ?? []) {
              const m = byMetric.get(r.metric_key) ?? {
                label: r.metric_key,
                unit: r.unit,
                points: [],
              };
              m.points.push({ asOf: r.as_of, value: Number(r.value), unit: r.unit });
              byMetric.set(r.metric_key, m);
            }
            ledger = [...byMetric.values()].map((m) => ({
              label: m.label,
              unit: m.unit,
              points: m.points,
            }));

            const { data: obs } = await svc
              .from("pulse_observations")
              .select("evidence, as_of")
              .eq("pulse_company_id", p.pulse_company_id)
              .eq("status", "confirmed")
              .not("evidence", "is", null)
              .order("as_of", { ascending: false })
              .limit(6);
            evidence = (obs ?? [])
              .filter((o) => o.evidence)
              .map((o) => ({ quote: o.evidence as string, asOf: o.as_of ?? run.period_end }));
          }

          const tear = await buildTearSheet({
            positionName: p.name,
            security: p.security,
            periodLabel: periodLabel(run.period_end),
            economics,
            ledger,
            evidence,
            priorMarkUsd: null,
          });
          await svc.from("qc_tear_sheets").upsert(
            {
              run_id: runId,
              position_id: p.id,
              status: tear.usedTemplate ? "fallback" : "ready",
              findings: tear.findings as unknown as Json,
              prose_markdown: tear.markdown,
              citation_audit: tear.citationAudit as unknown as Json,
              numeral_audit: tear.numeralAudit as unknown as Json,
              used_template: tear.usedTemplate,
            },
            { onConflict: "run_id,position_id" },
          );
          return {
            findings: { usedTemplate: tear.usedTemplate },
            summary: tear.usedTemplate
              ? `${p.name}: position figures only.`
              : `${p.name}: drafted from confirmed data.`,
          };
        }),
      ),
    ),
  );
}

// ---------------------------------------------------------------------------
// Run dispatcher (atomic fenced claim + attempt cap)
// ---------------------------------------------------------------------------

export async function runQuarterRun(runId: string): Promise<void> {
  const svc = createServiceClient();
  const { data: run } = await svc
    .from("qc_runs")
    .select("id, status, kind, qc_fund_id, period_end, document_id, attempt_count")
    .eq("id", runId)
    .maybeSingle();
  if (!run) return;
  if (run.status === "succeeded" || run.status === "canceled") return;
  if (run.attempt_count >= MAX_ATTEMPTS) return; // parked

  const claimStamp = new Date().toISOString();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();
  const { data: claimed } = await svc
    .from("qc_runs")
    .update({
      status: "running",
      started_at: claimStamp,
      error: null,
      attempt_count: run.attempt_count + 1,
    })
    .eq("id", runId)
    .or(
      `status.in.(queued,failed),and(status.eq.running,started_at.lt."${stuckBefore}"),and(status.eq.running,started_at.is.null)`,
    )
    .select("id");
  if (!claimed?.length) return;

  const fail = async (message: string) => {
    await svc
      .from("qc_runs")
      .update({ status: "failed", error: message, finished_at: new Date().toISOString() })
      .eq("id", runId)
      .eq("started_at", claimStamp);
  };

  const { data: stepRows } = await svc
    .from("qc_run_steps")
    .select("id, step, status, findings")
    .eq("run_id", runId);
  const steps = new Map<string, StepRow>(((stepRows ?? []) as StepRow[]).map((s) => [s.step, s]));

  try {
    if (run.kind === "assemble") {
      if (!run.period_end) {
        await fail("The assembly has no quarter end.");
        return;
      }
      await runAssemblePipeline(
        svc,
        runId,
        steps,
        { qc_fund_id: run.qc_fund_id, period_end: run.period_end },
        claimStamp,
      );
      return;
    }

    if (!run.document_id) {
      await fail("The run has no document.");
      return;
    }
    const { data: doc } = await svc
      .from("qc_documents")
      .select("id, qc_fund_id, kind, lp_id, period_end, markdown, parse_status, parse_job_id")
      .eq("id", run.document_id)
      .maybeSingle();
    if (!doc) {
      await fail("Document not found.");
      return;
    }
    if (!doc.markdown?.trim()) {
      if (doc.parse_job_id && doc.parse_status !== "failed") {
        // Still parsing: hand the run back; the cron re-kicks when text lands.
        await svc
          .from("qc_runs")
          .update({ status: "queued", started_at: null, attempt_count: run.attempt_count })
          .eq("id", runId)
          .eq("started_at", claimStamp);
        return;
      }
      await fail("The document has no readable text.");
      return;
    }

    if (run.kind === "register") {
      await runRegisterPipeline(svc, runId, steps, {
        id: doc.id,
        qc_fund_id: doc.qc_fund_id,
        kind: doc.kind,
        lp_id: doc.lp_id,
        markdown: doc.markdown,
      });
    } else {
      await runStatementPipeline(svc, runId, steps, {
        id: doc.id,
        qc_fund_id: doc.qc_fund_id,
        period_end: doc.period_end,
        markdown: doc.markdown,
      });
    }
    await svc
      .from("qc_runs")
      .update({ status: "succeeded", finished_at: new Date().toISOString() })
      .eq("id", runId)
      .eq("started_at", claimStamp);
  } catch (e) {
    console.error("[quarter] run failed:", runId, e);
    await fail(errMsg(e));
  }
}

// ---------------------------------------------------------------------------
// Cron safety net: submit + poll parses, ensure doc runs, drain the queue.
// ---------------------------------------------------------------------------

// Idempotent ensure (the 23505-as-already-queued convention).
export async function ensureDocumentRun(
  svc: Svc,
  doc: { id: string; qc_fund_id: string; kind: string },
): Promise<void> {
  const kind =
    doc.kind === "admin_statement" ? "statement" : doc.kind === "prior_letter" ? null : "register";
  if (!kind) return; // prior letters are style material, not extraction targets
  const { error } = await svc
    .from("qc_runs")
    .insert({ qc_fund_id: doc.qc_fund_id, kind, document_id: doc.id, status: "queued" });
  if (error && error.code !== "23505") throw error;
}

export async function advanceQuarterParses(
  max = QUARTER_PARSE_LIMIT,
): Promise<{ submitted: number; parsed: number }> {
  const svc = createServiceClient();
  let submitted = 0;
  let parsed = 0;

  // Submit queued documents (bounded; the LlamaParse account budget is shared
  // with Flow and Pulse, so quarter docs trickle one per tick).
  const { data: queued } = await svc
    .from("qc_documents")
    .select("id, qc_fund_id, kind, filename, content_type, storage_path")
    .eq("parse_status", "queued")
    .not("storage_path", "is", null)
    .order("created_at", { ascending: true })
    .limit(max);
  for (const doc of queued ?? []) {
    try {
      const { data: blob, error } = await svc.storage
        .from("quarter-docs")
        .download(doc.storage_path as string);
      if (error || !blob) throw error ?? new Error("download failed");
      const bytes = Buffer.from(await blob.arrayBuffer());
      const instruction =
        doc.kind === "admin_statement" ? STATEMENT_PARSE_INSTRUCTION : LEGAL_PARSE_INSTRUCTION;
      const jobId = await startParseJob(
        bytes,
        doc.filename ?? "document.pdf",
        doc.content_type ?? "application/pdf",
        instruction,
      );
      await svc
        .from("qc_documents")
        .update({ parse_status: "parsing", parse_job_id: jobId })
        .eq("id", doc.id);
      submitted++;
    } catch (e) {
      console.error("[quarter] parse submit failed:", doc.id, e);
      // stays queued; retried next tick
    }
  }

  // Poll running parses.
  const { data: parsing } = await svc
    .from("qc_documents")
    .select("id, qc_fund_id, kind, parse_job_id")
    .eq("parse_status", "parsing")
    .not("parse_job_id", "is", null)
    .limit(5);
  for (const doc of parsing ?? []) {
    try {
      const status = await getParseStatus(doc.parse_job_id as string);
      if (status === "SUCCESS") {
        const markdown = await getParseMarkdown(doc.parse_job_id as string);
        await svc
          .from("qc_documents")
          .update({ parse_status: "parsed", markdown })
          .eq("id", doc.id);
        await ensureDocumentRun(svc, doc);
        parsed++;
      } else if (status === "ERROR" || status === "CANCELED") {
        await svc
          .from("qc_documents")
          .update({ parse_status: "failed", error: "The document could not be read." })
          .eq("id", doc.id);
      }
    } catch (e) {
      console.error("[quarter] parse poll failed:", doc.id, e);
    }
  }
  return { submitted, parsed };
}

export async function processPendingQuarterRuns(maxRuns = 2): Promise<{ processed: string[] }> {
  const svc = createServiceClient();
  const stuckBefore = new Date(Date.now() - STUCK_AFTER_MS).toISOString();
  const { data: queued } = await svc
    .from("qc_runs")
    .select("id, attempt_count")
    .eq("status", "queued")
    .lt("attempt_count", MAX_ATTEMPTS)
    .limit(maxRuns);
  const { data: stuck } = await svc
    .from("qc_runs")
    .select("id, attempt_count")
    .eq("status", "running")
    .lt("started_at", stuckBefore)
    .lt("attempt_count", MAX_ATTEMPTS)
    .limit(maxRuns);
  const ids = [...new Set([...(queued ?? []), ...(stuck ?? [])].map((r) => r.id))].slice(
    0,
    maxRuns,
  );
  for (const id of ids) {
    await runQuarterRun(id).catch((e) => console.error("[cron/quarter] run failed", id, e));
  }
  return { processed: ids };
}
