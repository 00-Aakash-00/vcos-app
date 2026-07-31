// RLS-scoped reads for the Terms surfaces (SSR client; the SELECT policies on
// term_sheets/*_clauses/ts_runs/ts_run_steps/term_simulations scope everything).
//
// RLS is the *visibility* boundary, not the *workspace* boundary: it admits the
// caller's personal rows AND every fund they belong to. Any query that backs a
// workspace-scoped list must therefore filter on the active scope as well, or
// one workspace's sheets show up inside another.

import { getActiveContext } from "@/lib/funds/context";
import { createClient } from "@/lib/supabase/server";
import type { ClauseCell, ClauseGroup, ClauseKey, Severity, TermSheetSummary } from "./types";

export interface TermSheetListItem {
  id: string;
  title: string | null;
  side: string;
  source: string;
  status: string;
  injectionDetected: boolean;
  summary: (TermSheetSummary & { meta?: Record<string, unknown> }) | null;
  companyProfileId: string | null;
  createdAt: string;
}

export interface TermSheetClauseRow {
  clauseKey: ClauseKey;
  group: ClauseGroup;
  cell: ClauseCell;
  normalized: Record<string, unknown> | null;
  severity: Severity;
  walkAway: boolean;
  explanation: string | null;
  rationale: string | null;
  needsReview: boolean;
}

export interface TermSheetRunStep {
  step: string;
  status: string;
  title: string | null;
  summary: string | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface TermSheetRunInfo {
  id: string;
  kind: string;
  status: string;
  error: string | null;
  report: Record<string, unknown> | null;
  startedAt: string | null;
  finishedAt: string | null;
  steps: TermSheetRunStep[];
}

export interface TermSimulationRow {
  kind: string;
  inputs: Record<string, unknown>;
  outputs: Record<string, unknown>;
  narrativeTemplates: Record<string, unknown>;
}

export interface TermSheetDetail extends TermSheetListItem {
  clauses: TermSheetClauseRow[];
  runs: TermSheetRunInfo[];
  simulations: TermSimulationRow[];
  counterToTermSheetId: string | null;
  /** The drafted document (issued sheets) for in-app preview. */
  documentMarkdown: string | null;
}

function rowToListItem(row: Record<string, unknown>): TermSheetListItem {
  return {
    id: row.id as string,
    title: (row.title as string | null) ?? null,
    side: row.side as string,
    source: row.source as string,
    status: row.status as string,
    injectionDetected: Boolean(row.injection_detected),
    summary: (row.summary as TermSheetListItem["summary"]) ?? null,
    companyProfileId: (row.company_profile_id as string | null) ?? null,
    createdAt: row.created_at as string,
  };
}

export async function listTermSheets(): Promise<TermSheetListItem[]> {
  const supabase = await createClient();
  const { context } = await getActiveContext();
  const fundId = context.kind === "fund" ? context.fund.id : null;
  let query = supabase
    .from("term_sheets")
    .select(
      "id, title, side, source, status, injection_detected, summary, company_profile_id, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(100);
  query = fundId ? query.eq("fund_id", fundId) : query.is("fund_id", null);
  const { data } = await query;
  return (data ?? []).map((r) => rowToListItem(r as Record<string, unknown>));
}

export async function listTermSheetsForProfile(
  companyProfileId: string,
): Promise<TermSheetListItem[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("term_sheets")
    .select(
      "id, title, side, source, status, injection_detected, summary, company_profile_id, created_at",
    )
    .eq("company_profile_id", companyProfileId)
    .order("created_at", { ascending: false });
  return (data ?? []).map((r) => rowToListItem(r as Record<string, unknown>));
}

export async function getTermSheetDetail(id: string): Promise<TermSheetDetail | null> {
  const supabase = await createClient();
  const { data: sheet } = await supabase
    .from("term_sheets")
    .select(
      "id, title, side, source, status, injection_detected, summary, company_profile_id, created_at, counter_to_term_sheet_id, document_markdown",
    )
    .eq("id", id)
    .maybeSingle();
  if (!sheet) return null;

  const [{ data: clauses }, { data: runs }, { data: simulations }] = await Promise.all([
    supabase
      .from("term_sheet_clauses")
      .select(
        "clause_key, clause_group, cell, normalized, severity, walk_away, explanation, rationale, needs_review",
      )
      .eq("term_sheet_id", id),
    supabase
      .from("ts_runs")
      .select("id, kind, status, error, report, started_at, finished_at, created_at")
      .eq("term_sheet_id", id)
      .order("created_at", { ascending: false })
      .limit(6),
    supabase
      .from("term_simulations")
      .select("kind, inputs, outputs, narrative_templates")
      .eq("term_sheet_id", id),
  ]);

  const runIds = (runs ?? []).map((r) => r.id);
  const { data: steps } = runIds.length
    ? await supabase
        .from("ts_run_steps")
        .select("run_id, step, status, title, summary, error, started_at, finished_at")
        .in("run_id", runIds)
        .order("created_at", { ascending: true })
    : { data: [] as Record<string, unknown>[] };

  const stepsByRun = new Map<string, TermSheetRunStep[]>();
  for (const s of (steps ?? []) as Record<string, unknown>[]) {
    const runId = s.run_id as string;
    const list = stepsByRun.get(runId) ?? [];
    list.push({
      step: s.step as string,
      status: s.status as string,
      title: (s.title as string | null) ?? null,
      summary: (s.summary as string | null) ?? null,
      error: (s.error as string | null) ?? null,
      startedAt: (s.started_at as string | null) ?? null,
      finishedAt: (s.finished_at as string | null) ?? null,
    });
    stepsByRun.set(runId, list);
  }

  return {
    ...rowToListItem(sheet as Record<string, unknown>),
    counterToTermSheetId: (sheet.counter_to_term_sheet_id as string | null) ?? null,
    // Only issued sheets preview their document in-app; received sheets' source
    // text stays out of the payload.
    documentMarkdown:
      sheet.side === "issued" ? ((sheet.document_markdown as string | null) ?? null) : null,
    clauses: (clauses ?? []).map((c) => ({
      clauseKey: c.clause_key as ClauseKey,
      group: c.clause_group as ClauseGroup,
      cell: c.cell as unknown as ClauseCell,
      normalized: (c.normalized as Record<string, unknown> | null) ?? null,
      severity: c.severity as Severity,
      walkAway: Boolean(c.walk_away),
      explanation: (c.explanation as string | null) ?? null,
      rationale: (c.rationale as string | null) ?? null,
      needsReview: Boolean(c.needs_review),
    })),
    runs: (runs ?? []).map((r) => ({
      id: r.id,
      kind: r.kind,
      status: r.status,
      error: (r.error as string | null) ?? null,
      report: (r.report as Record<string, unknown> | null) ?? null,
      startedAt: (r.started_at as string | null) ?? null,
      finishedAt: (r.finished_at as string | null) ?? null,
      steps: stepsByRun.get(r.id) ?? [],
    })),
    simulations: (simulations ?? []).map((s) => ({
      kind: s.kind as string,
      inputs: (s.inputs as Record<string, unknown>) ?? {},
      outputs: (s.outputs as Record<string, unknown>) ?? {},
      narrativeTemplates: (s.narrative_templates as Record<string, unknown>) ?? {},
    })),
  };
}
