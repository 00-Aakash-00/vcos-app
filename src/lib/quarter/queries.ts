// Read-side queries for Quarter Close. Server components only — every read
// runs through the AUTHENTICATED client, so RLS is the visibility boundary.

import { getActiveContext } from "@/lib/funds/context";
import { createClient } from "@/lib/supabase/server";
import { TERM_DEFS, type TermKey } from "./lpa-norms";
import { MAX_ATTEMPTS } from "./orchestrate";

export interface VehicleOverview {
  id: string;
  name: string;
  vintageYear: number | null;
  firstCloseDate: string;
  investmentPeriodEnd: string | null;
  gpEntityName: string | null;
  adminName: string | null;
  lpCount: number;
  committedUsd: number;
  flowCount: number;
  positionCount: number;
  termsProposed: number;
  termsConfirmed: number;
}

// The active scope's vehicle (v1: one vehicle per scope surface; the first
// by creation date wins until a switcher exists). RLS alone is not enough
// here: a user can see both their personal vehicles and every fund vehicle
// they belong to, so without the scope filter the oldest row across ALL
// scopes wins and Vista shows a personal vehicle inside a fund workspace.
export async function getVehicle(): Promise<VehicleOverview | null> {
  const supabase = await createClient();
  const { context } = await getActiveContext();
  const fundId = context.kind === "fund" ? context.fund.id : null;
  let vehicleQuery = supabase
    .from("qc_funds")
    .select(
      "id, name, vintage_year, first_close_date, investment_period_end, gp_entity_name, admin_name",
    )
    .order("created_at", { ascending: true })
    .limit(1);
  vehicleQuery = fundId ? vehicleQuery.eq("fund_id", fundId) : vehicleQuery.is("fund_id", null);
  const { data: vehicle } = await vehicleQuery.maybeSingle();
  if (!vehicle) return null;

  const [{ data: lps }, { count: flowCount }, { count: positionCount }, { data: terms }] =
    await Promise.all([
      supabase.from("qc_lps").select("committed_usd").eq("qc_fund_id", vehicle.id),
      supabase
        .from("qc_lp_flows")
        .select("id, qc_lps!inner(qc_fund_id)", { count: "exact", head: true })
        .eq("qc_lps.qc_fund_id", vehicle.id),
      supabase
        .from("qc_positions")
        .select("id", { count: "exact", head: true })
        .eq("qc_fund_id", vehicle.id),
      supabase.from("qc_terms").select("status").eq("qc_fund_id", vehicle.id),
    ]);

  return {
    id: vehicle.id,
    name: vehicle.name,
    vintageYear: vehicle.vintage_year,
    firstCloseDate: vehicle.first_close_date,
    investmentPeriodEnd: vehicle.investment_period_end,
    gpEntityName: vehicle.gp_entity_name,
    adminName: vehicle.admin_name,
    lpCount: lps?.length ?? 0,
    committedUsd: (lps ?? []).reduce((s, l) => s + Number(l.committed_usd), 0),
    flowCount: flowCount ?? 0,
    positionCount: positionCount ?? 0,
    termsProposed: (terms ?? []).filter((t) => t.status === "proposed").length,
    termsConfirmed: (terms ?? []).filter((t) => t.status === "confirmed").length,
  };
}

export interface LpWithTotals {
  id: string;
  name: string;
  kind: "individual" | "institution" | "fund_of_funds" | "gp_commit";
  email: string | null;
  committedUsd: number;
  called: number;
  distributed: number;
  recallable: number;
  flowCount: number;
}

export async function getRoster(qcFundId: string): Promise<LpWithTotals[]> {
  const supabase = await createClient();
  const { data: lps } = await supabase
    .from("qc_lps")
    .select("id, name, kind, email, committed_usd, qc_lp_flows ( kind, amount_usd )")
    .eq("qc_fund_id", qcFundId)
    .order("committed_usd", { ascending: false });
  return (lps ?? []).map((lp) => {
    const flows = (lp.qc_lp_flows ?? []) as { kind: string; amount_usd: number }[];
    const sum = (k: string) =>
      flows.filter((f) => f.kind === k).reduce((s, f) => s + Number(f.amount_usd), 0);
    return {
      id: lp.id,
      name: lp.name,
      kind: lp.kind as LpWithTotals["kind"],
      email: lp.email,
      committedUsd: Number(lp.committed_usd),
      called: sum("call"),
      distributed: sum("distribution") + sum("recallable_distribution"),
      recallable: sum("recallable_distribution"),
      flowCount: flows.length,
    };
  });
}

export interface FlowRow {
  id: string;
  lpId: string;
  lpName: string;
  kind: "call" | "distribution" | "recallable_distribution";
  amountUsd: number;
  flowDate: string;
  callNumber: number | null;
  memo: string | null;
  source: "entered" | "imported";
}

export async function getFlows(qcFundId: string): Promise<FlowRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("qc_lp_flows")
    .select(
      "id, lp_id, kind, amount_usd, flow_date, call_number, memo, source, qc_lps!inner ( name, qc_fund_id )",
    )
    .eq("qc_lps.qc_fund_id", qcFundId)
    .order("flow_date", { ascending: true });
  return (data ?? []).map((f) => ({
    id: f.id,
    lpId: f.lp_id,
    lpName: (f.qc_lps as unknown as { name: string }).name,
    kind: f.kind as FlowRow["kind"],
    amountUsd: Number(f.amount_usd),
    flowDate: f.flow_date,
    callNumber: f.call_number,
    memo: f.memo,
    source: f.source as FlowRow["source"],
  }));
}

export interface PositionRow {
  id: string;
  name: string;
  security: string | null;
  status: "active" | "exited" | "written_off";
  pulseCompanyId: string | null;
  totalInvested: number;
  costBasis: number;
  realized: number;
  liveMark: { periodEnd: string; valueUsd: number; carriedForward: boolean } | null;
  priorMark: { periodEnd: string; valueUsd: number } | null;
}

export async function getPositions(qcFundId: string, periodEnd?: string): Promise<PositionRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("qc_positions")
    .select(
      "id, name, security, status, pulse_company_id, qc_position_events ( kind, amount_usd, cost_relieved_usd, event_date ), qc_marks ( period_end, value_usd, carried_forward, superseded )",
    )
    .eq("qc_fund_id", qcFundId)
    .order("name", { ascending: true });
  return (data ?? []).map((p) => {
    const events = (p.qc_position_events ?? []) as {
      kind: string;
      amount_usd: number;
      cost_relieved_usd: number | null;
      event_date: string;
    }[];
    let invested = 0;
    let cost = 0;
    let realized = 0;
    for (const e of events) {
      const amt = Number(e.amount_usd);
      if (e.kind === "investment" || e.kind === "follow_on") {
        invested += amt;
        cost += amt;
      } else if (e.kind === "proceeds") {
        cost -= Number(e.cost_relieved_usd ?? 0);
        realized += amt;
      } else if (e.kind === "write_off") {
        cost -= amt;
      }
    }
    const marks = (
      (p.qc_marks ?? []) as {
        period_end: string;
        value_usd: number;
        carried_forward: boolean;
        superseded: boolean;
      }[]
    )
      .filter((m) => !m.superseded)
      .sort((a, b) => (a.period_end < b.period_end ? 1 : -1));
    const live = periodEnd
      ? (marks.find((m) => m.period_end === periodEnd) ?? null)
      : (marks[0] ?? null);
    const prior =
      marks.find((m) => m.period_end < (periodEnd ?? live?.period_end ?? "9999-12-31")) ?? null;
    return {
      id: p.id,
      name: p.name,
      security: p.security,
      status: p.status as PositionRow["status"],
      pulseCompanyId: p.pulse_company_id,
      totalInvested: invested,
      costBasis: cost,
      realized,
      liveMark: live
        ? {
            periodEnd: live.period_end,
            valueUsd: Number(live.value_usd),
            carriedForward: live.carried_forward,
          }
        : null,
      priorMark: prior ? { periodEnd: prior.period_end, valueUsd: Number(prior.value_usd) } : null,
    };
  });
}

export interface QcDocumentRow {
  id: string;
  kind: "lpa" | "side_letter" | "admin_statement" | "prior_letter";
  lpId: string | null;
  periodEnd: string | null;
  filename: string | null;
  parseStatus: "queued" | "parsing" | "parsed" | "failed";
  createdAt: string;
}

export async function getDocuments(qcFundId: string): Promise<QcDocumentRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("qc_documents")
    .select("id, kind, lp_id, period_end, filename, parse_status, created_at")
    .eq("qc_fund_id", qcFundId)
    .order("created_at", { ascending: false });
  return (data ?? []).map((d) => ({
    id: d.id,
    kind: d.kind as QcDocumentRow["kind"],
    lpId: d.lp_id,
    periodEnd: d.period_end,
    filename: d.filename,
    parseStatus: d.parse_status as QcDocumentRow["parseStatus"],
    createdAt: d.created_at,
  }));
}

// ---- Fund Terms Register ----------------------------------------------------

export interface RegisterEntry {
  id: string;
  termKey: TermKey;
  label: string;
  explainSeed: string;
  norm: string;
  bookRef: string;
  group: string;
  lpId: string | null;
  lpName: string | null;
  status: "proposed" | "confirmed" | "rejected";
  severity: "ok" | "info" | "caution" | "red_flag";
  /** Plain-English display of the value (built in code from normalized). */
  display: string;
  evidence: string | null;
  reviewReason: string | null;
  isAbsent: boolean;
  mathRelevant: boolean;
}

// Render a normalized term value as a short plain-English string for the card.
function displayTerm(termKey: TermKey, normalized: Record<string, unknown> | null): string {
  if (!normalized) return "Not addressed";
  const n = normalized;
  switch (termKey) {
    case "management_fee_rate":
      return `${n.pct}% on ${String(n.basis).replace("_", " ")} capital`;
    case "management_fee_step_down": {
      const sched = (n.schedule as { pct: number; basis: string }[]) ?? [];
      return (
        sched.map((s) => `${s.pct}% on ${s.basis.replace("_", " ")}`).join(", then ") ||
        "Steps down"
      );
    }
    case "carried_interest_rate":
      return `${n.pct}%`;
    case "preferred_return_hurdle":
      return `${n.pct}%${n.compounding === "annual" ? ", compounded annually" : n.compounding === "none" ? ", simple" : ""}`;
    case "waterfall_type":
      return n.kind === "european"
        ? "Whole-fund (European)"
        : n.kind === "american"
          ? "Deal-by-deal (American)"
          : "Hybrid";
    case "gp_catch_up":
      return n.present ? `${n.pct ?? 100}% catch-up` : "None";
    case "clawback":
      return n.present
        ? `Yes${n.interim ? ", with interim true-ups" : ""}${n.escrowPct ? `, ${n.escrowPct}% escrow` : ""}`
        : "None";
    case "recycling":
      return n.permitted
        ? `Up to ${n.capPctOfCommitments ?? "?"}% of commitments`
        : "Not permitted";
    case "investment_period":
      return `${n.years} years`;
    case "fund_term":
      return `${n.years} years`;
    case "gp_commitment":
      return n.pct !== null
        ? `${n.pct}% of the fund`
        : n.usd !== null
          ? `$${Number(n.usd).toLocaleString("en-US")}`
          : "Yes";
    case "side_letter_fee_break":
      return [
        n.mgmtPctOverride !== null ? `fee ${n.mgmtPctOverride}%` : null,
        n.carryPctOverride !== null ? `carry ${n.carryPctOverride}%` : null,
      ]
        .filter(Boolean)
        .join(", ");
    case "key_man_provision":
      return n.present ? `Yes (${n.consequence ?? "stated consequence"})` : "None";
    case "no_fault_divorce":
      return n.thresholdPct !== null ? `${n.thresholdPct}% of LP interests` : "Yes";
    case "lpac":
      return n.present ? `Yes${n.size ? ` (${n.size} members)` : ""}` : "None";
    case "reporting_obligations":
      return [
        n.quarterlyDeadlineDays ? `quarterly within ${n.quarterlyDeadlineDays} days` : null,
        n.annualAuditedDeadlineDays ? `audited within ${n.annualAuditedDeadlineDays} days` : null,
      ]
        .filter(Boolean)
        .join(", ");
    case "valuation_policy":
      return n.standard === "asc_820"
        ? "ASC 820 fair value"
        : n.standard === "ipev"
          ? "IPEV"
          : "Other";
    case "fee_offset":
      return `${n.pct}% offset`;
    case "mfn_clause":
      return n.present ? "Yes" : "None";
    default:
      if ("present" in n) return n.present ? "Yes" : "None";
      return "Recorded";
  }
}

export interface RegisterView {
  proposed: RegisterEntry[];
  confirmed: RegisterEntry[];
}

export async function getRegister(qcFundId: string): Promise<RegisterView> {
  const supabase = await createClient();
  const [{ data: terms }, { data: lps }] = await Promise.all([
    supabase
      .from("qc_terms")
      .select("id, term_key, lp_id, status, severity, normalized, cell, review_reason")
      .eq("qc_fund_id", qcFundId)
      .neq("status", "rejected"),
    supabase.from("qc_lps").select("id, name").eq("qc_fund_id", qcFundId),
  ]);
  const lpName = new Map((lps ?? []).map((l) => [l.id, l.name]));
  const entries: RegisterEntry[] = (terms ?? []).map((t) => {
    const key = t.term_key as TermKey;
    const def = TERM_DEFS[key];
    const normalized = t.normalized as Record<string, unknown> | null;
    const cell = (t.cell ?? {}) as { status?: string; evidence?: string | null };
    const isAbsent = cell.status === "missing";
    return {
      id: t.id,
      termKey: key,
      label: def.label,
      explainSeed: def.explainSeed,
      norm: def.norm,
      bookRef: def.bookRef,
      group: def.group,
      lpId: t.lp_id,
      lpName: t.lp_id ? (lpName.get(t.lp_id) ?? null) : null,
      status: t.status as RegisterEntry["status"],
      severity: t.severity as RegisterEntry["severity"],
      display: isAbsent ? "Not addressed in the document" : displayTerm(key, normalized),
      evidence: cell.evidence ?? null,
      reviewReason: t.review_reason,
      isAbsent,
      mathRelevant: def.mathRelevant,
    };
  });
  // Stable order: by group, then label.
  entries.sort((a, b) =>
    a.group === b.group ? a.label.localeCompare(b.label) : a.group.localeCompare(b.group),
  );
  return {
    proposed: entries.filter((e) => e.status === "proposed"),
    confirmed: entries.filter((e) => e.status === "confirmed"),
  };
}

// ---- Quarter workspace + pack ----------------------------------------------

export interface QuarterRunView {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed" | "canceled";
  periodEnd: string;
  error: string | null;
  /** A failed run that has exhausted its attempts: the cron will not retry it. */
  parked: boolean;
  steps: { step: string; title: string | null; status: string; summary: string | null }[];
}

export async function getLatestRun(
  qcFundId: string,
  periodEnd: string,
): Promise<QuarterRunView | null> {
  const supabase = await createClient();
  const { data: run } = await supabase
    .from("qc_runs")
    .select("id, status, period_end, error, attempt_count")
    .eq("qc_fund_id", qcFundId)
    .eq("kind", "assemble")
    .eq("period_end", periodEnd)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!run) return null;
  const { data: steps } = await supabase
    .from("qc_run_steps")
    .select("step, title, status, summary, created_at")
    .eq("run_id", run.id)
    .order("created_at", { ascending: true });
  return {
    id: run.id,
    status: run.status as QuarterRunView["status"],
    periodEnd: run.period_end as string,
    error: run.error,
    parked: run.status === "failed" && (run.attempt_count ?? 0) >= MAX_ATTEMPTS,
    steps: (steps ?? []).map((s) => ({
      step: s.step,
      title: s.title,
      status: s.status,
      summary: s.summary,
    })),
  };
}

export interface DiscrepancyView {
  id: string;
  code: string;
  lpName: string | null;
  computedUsd: number | null;
  statementUsd: number | null;
  deltaUsd: number | null;
  detail: string;
  status: "open" | "acknowledged" | "resolved";
  resolutionNote: string | null;
}

export interface TearSheetView {
  positionName: string;
  markdown: string;
  usedTemplate: boolean;
}

export interface PackView {
  runId: string;
  status: QuarterRunView["status"];
  periodEnd: string;
  fundName: string;
  performance: Record<string, number | null>;
  perLp: {
    name: string;
    contributions: number;
    distributions: number;
    feesCum: number;
    carryAllocated: number;
    ending: number;
    unfundedCommitment: number;
  }[];
  audit: Record<string, string>;
  checks: { key: string; pass: boolean; detail: string }[];
  discrepancies: DiscrepancyView[];
  tearSheets: TearSheetView[];
  letter: {
    markdown: string;
    edited: string | null;
    status: string;
    usedTemplate: boolean;
    exportedDocId: string | null;
  } | null;
}

export async function getPack(qcFundId: string, periodEnd: string): Promise<PackView | null> {
  const supabase = await createClient();
  const { data: run } = await supabase
    .from("qc_runs")
    .select("id, status, period_end, report")
    .eq("qc_fund_id", qcFundId)
    .eq("kind", "assemble")
    .eq("period_end", periodEnd)
    .eq("status", "succeeded")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!run) return null;

  const report = (run.report ?? {}) as {
    math?: {
      fund?: Record<string, number | null>;
      perLp?: PackView["perLp"];
      audit?: Record<string, string>;
      checks?: { key: string; pass: boolean; detail: string }[];
    };
  };
  const math = report.math ?? {};

  const [{ data: vehicle }, { data: discRows }, { data: tearRows }, { data: letterRow }] =
    await Promise.all([
      supabase.from("qc_funds").select("name").eq("id", qcFundId).maybeSingle(),
      supabase
        .from("qc_discrepancies")
        .select(
          "id, code, lp_id, computed_usd, statement_usd, delta_usd, detail, status, resolution_note",
        )
        .eq("run_id", run.id),
      supabase
        .from("qc_tear_sheets")
        .select("prose_markdown, used_template, qc_positions ( name )")
        .eq("run_id", run.id),
      supabase
        .from("qc_letters")
        .select("draft_markdown, edited_markdown, status, used_template, generated_document_id")
        .eq("run_id", run.id)
        .maybeSingle(),
    ]);

  const { data: lps } = await supabase.from("qc_lps").select("id, name").eq("qc_fund_id", qcFundId);
  const lpName = new Map((lps ?? []).map((l) => [l.id, l.name]));

  return {
    runId: run.id,
    status: run.status as QuarterRunView["status"],
    periodEnd: run.period_end as string,
    fundName: vehicle?.name ?? "the Fund",
    performance: math.fund ?? {},
    perLp: math.perLp ?? [],
    audit: math.audit ?? {},
    checks: math.checks ?? [],
    discrepancies: (discRows ?? []).map((d) => ({
      id: d.id,
      code: d.code,
      lpName: d.lp_id ? (lpName.get(d.lp_id) ?? null) : null,
      computedUsd: d.computed_usd === null ? null : Number(d.computed_usd),
      statementUsd: d.statement_usd === null ? null : Number(d.statement_usd),
      deltaUsd: d.delta_usd === null ? null : Number(d.delta_usd),
      detail: d.detail ?? "",
      status: d.status as DiscrepancyView["status"],
      resolutionNote: d.resolution_note,
    })),
    tearSheets: (tearRows ?? []).map((t) => ({
      positionName: (t.qc_positions as unknown as { name: string } | null)?.name ?? "Position",
      markdown: t.prose_markdown ?? "",
      usedTemplate: t.used_template,
    })),
    letter: letterRow
      ? {
          markdown: letterRow.draft_markdown ?? "",
          edited: letterRow.edited_markdown,
          status: letterRow.status,
          usedTemplate: letterRow.used_template,
          exportedDocId: letterRow.generated_document_id,
        }
      : null,
  };
}
