// Read layer for the DD UI. SSR client => RLS scopes everything to the caller.
// Used by the investment screen (initial render) and the progress-polling action.

import { createClient } from "@/lib/supabase/server";
import type { Findings, StoredReport } from "./schemas";

export interface DdRunView {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed" | "canceled";
  stage: string | null;
  report: StoredReport | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface DdStepView {
  id: string;
  workstream: string;
  status: "queued" | "running" | "succeeded" | "failed";
  title: string | null;
  summary: string | null;
  /** The full deep analysis (Markdown) shown in the report. */
  analysis: string | null;
  findings: Findings | null;
  tokens: number | null;
}

export interface DdProgress {
  run: DdRunView | null;
  steps: DdStepView[];
}

export async function getLatestDdRun(companyProfileId: string): Promise<DdRunView | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("dd_runs")
    .select("id, status, stage, report, error, started_at, finished_at, created_at")
    .eq("company_profile_id", companyProfileId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return {
    id: data.id,
    status: data.status as DdRunView["status"],
    stage: data.stage,
    report: (data.report as unknown as StoredReport | null) ?? null,
    error: data.error,
    startedAt: data.started_at,
    finishedAt: data.finished_at,
    createdAt: data.created_at,
  };
}

export async function getDdRunSteps(runId: string): Promise<DdStepView[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("dd_run_steps")
    .select("id, workstream, status, title, summary, analysis, findings, tokens, created_at")
    .eq("run_id", runId)
    .order("created_at", { ascending: true });
  return (data ?? []).map((s) => ({
    id: s.id,
    workstream: s.workstream,
    status: s.status as DdStepView["status"],
    title: s.title,
    summary: s.summary,
    analysis: s.analysis,
    findings: (s.findings as unknown as Findings | null) ?? null,
    tokens: s.tokens,
  }));
}

export async function getDdProgress(companyProfileId: string): Promise<DdProgress> {
  const run = await getLatestDdRun(companyProfileId);
  const steps = run ? await getDdRunSteps(run.id) : [];
  return { run, steps };
}
