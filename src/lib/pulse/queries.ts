// Read-side queries for the Pulse UI. Authenticated client (RLS is the
// visibility gate), scoped to the active workspace like inbound/deals.ts.
// Everything the screens render is shaped here so components stay dumb.

import { cache } from "react";
import { getActiveContext } from "@/lib/funds/context";
import { createClient } from "@/lib/supabase/server";
import { collapseLedger } from "./compute";
import type { LedgerMathOutput } from "./ledger-math";
import { builtInByKey } from "./metrics";

export interface PulseFlagView {
  id: string;
  ruleKey: string;
  severity: "watch" | "warn" | "critical";
  copy: string;
  web: { title: string; url: string; snippet: string }[];
  firedAt: string;
}

export interface PulseCompanyRow {
  id: string;
  name: string;
  domain: string | null;
  status: "active" | "paused" | "exited";
  lastUpdateAt: string | null;
  runwayMonths: number | null;
  cash: string | null; // display-rounded from brief_audit_ref
  netBurn: string | null;
  revenueDeltaPct: string | null;
  pendingReview: number;
  flags: PulseFlagView[];
  silentDays: number | null;
}

export interface ObservationView {
  id: string;
  updateId: string;
  companyId: string;
  companyName: string;
  metricKey: string;
  metricLabel: string;
  value: number | null;
  unit: "usd" | "pct" | "count" | "months" | null;
  asOf: string | null;
  periodEnd: string | null;
  grain: "monthly" | "quarterly" | "annual" | null;
  periodStatus: "explicit" | "inferred" | "missing";
  evidence: string | null;
  reviewReason: string | null;
  keySource: "dictionary" | "model";
}

export interface UpdateView {
  id: string;
  companyId: string | null;
  companyName: string | null;
  source: "email" | "forward" | "upload" | "backfill";
  subject: string | null;
  senderName: string | null;
  senderEmail: string | null;
  bodyText: string | null;
  status: string;
  error: string | null;
  asOf: string | null;
  createdAt: string;
  pendingObservations: ObservationView[];
}

export interface PulseOverview {
  companies: PulseCompanyRow[];
  reviewUpdates: UpdateView[]; // updates with pending observations, grouped
  unassigned: UpdateView[];
  heatBuiltAt: string | null;
  updatesAddress: string | null;
}

interface ScopeFilter {
  fundId: string | null;
}

async function activeScope(): Promise<ScopeFilter> {
  const { context } = await getActiveContext();
  return { fundId: context.kind === "fund" ? context.fund.id : null };
}

const flagViews = (
  flags:
    | {
        id: string;
        rule_key: string;
        severity: string;
        details: unknown;
        fired_at: string;
        status: string;
      }[]
    | null,
): PulseFlagView[] =>
  (flags ?? [])
    .filter((f) => f.status === "open")
    .map((f) => {
      const details = (f.details ?? {}) as { copy?: string; web?: PulseFlagView["web"] };
      return {
        id: f.id,
        ruleKey: f.rule_key,
        severity: f.severity as PulseFlagView["severity"],
        copy: details.copy ?? f.rule_key,
        web: Array.isArray(details.web) ? details.web : [],
        firedAt: f.fired_at,
      };
    });

const obsView = (
  o: {
    id: string;
    update_id: string;
    pulse_company_id: string;
    metric_key: string;
    value: number | null;
    unit: string | null;
    as_of: string | null;
    period_end: string | null;
    grain: string | null;
    period_status: string;
    evidence: string | null;
    review_reason: string | null;
    votes: unknown;
  },
  companyName: string,
): ObservationView => {
  const votes = (o.votes ?? {}) as { label?: string; keySource?: string };
  return {
    id: o.id,
    updateId: o.update_id,
    companyId: o.pulse_company_id,
    companyName,
    metricKey: o.metric_key,
    metricLabel:
      builtInByKey.get(o.metric_key)?.label ??
      (typeof votes.label === "string" ? votes.label : o.metric_key),
    value: o.value == null ? null : Number(o.value),
    unit: (o.unit as ObservationView["unit"]) ?? null,
    asOf: o.as_of,
    periodEnd: o.period_end,
    grain: (o.grain as ObservationView["grain"]) ?? null,
    periodStatus: (o.period_status as ObservationView["periodStatus"]) ?? "missing",
    evidence: o.evidence,
    reviewReason: o.review_reason,
    keySource: votes.keySource === "dictionary" ? "dictionary" : "model",
  };
};

// The /pulse overview: companies with state + flags, the review queue grouped
// by update, unassigned updates, and the scope's updates address.
export const getPulseOverview = cache(async (): Promise<PulseOverview> => {
  const supabase = await createClient();
  const scope = await activeScope();

  let companiesQuery = supabase
    .from("pulse_companies")
    .select(
      "id, name, domain, status, last_update_at, pulse_company_state(computed, brief_audit_ref), pulse_flags(id, rule_key, severity, details, fired_at, status)",
    )
    .order("name");
  companiesQuery = scope.fundId
    ? companiesQuery.eq("fund_id", scope.fundId)
    : companiesQuery.is("fund_id", null);

  let pendingQuery = supabase
    .from("pulse_observations")
    .select(
      "id, update_id, pulse_company_id, metric_key, value, unit, as_of, period_end, grain, period_status, evidence, review_reason, votes",
    )
    .eq("needs_review", true)
    .is("reviewed_at", null)
    .order("created_at", { ascending: true });
  pendingQuery = scope.fundId
    ? pendingQuery.eq("fund_id", scope.fundId)
    : pendingQuery.is("fund_id", null);

  let updatesQuery = supabase
    .from("pulse_updates")
    .select(
      "id, pulse_company_id, source, subject, sender_name, sender_email, status, error, as_of, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(80);
  updatesQuery = scope.fundId
    ? updatesQuery.eq("fund_id", scope.fundId)
    : updatesQuery.is("fund_id", null);

  const [{ data: companies }, { data: pending }, { data: updates }, mailbox] = await Promise.all([
    companiesQuery,
    pendingQuery,
    updatesQuery,
    getUpdatesAddress(),
  ]);

  const nameById = new Map((companies ?? []).map((c) => [c.id, c.name]));
  const now = Date.now();

  const companyRows: PulseCompanyRow[] = (companies ?? []).map((c) => {
    const state = Array.isArray(c.pulse_company_state)
      ? c.pulse_company_state[0]
      : c.pulse_company_state;
    const computed = (state?.computed as LedgerMathOutput | null) ?? null;
    const audit = ((state?.brief_audit_ref as Record<string, string> | null) ?? {}) as Record<
      string,
      string
    >;
    const pendingCount = (pending ?? []).filter((o) => o.pulse_company_id === c.id).length;
    return {
      id: c.id,
      name: c.name,
      domain: c.domain,
      status: c.status as PulseCompanyRow["status"],
      lastUpdateAt: c.last_update_at,
      runwayMonths: computed?.runway_months ?? null,
      cash: audit.cash ?? null,
      netBurn: audit.net_burn ?? null,
      revenueDeltaPct:
        audit.arr_delta_pct ?? audit.mrr_delta_pct ?? audit.revenue_delta_pct ?? null,
      pendingReview: pendingCount,
      flags: flagViews(c.pulse_flags as Parameters<typeof flagViews>[0]),
      silentDays: c.last_update_at
        ? Math.floor((now - new Date(c.last_update_at).getTime()) / 86_400_000)
        : null,
    };
  });

  // Group pending observations under their updates (the queue's unit of work).
  const updateById = new Map(
    (updates ?? []).map((u) => [
      u.id,
      {
        id: u.id,
        companyId: u.pulse_company_id,
        companyName: u.pulse_company_id ? (nameById.get(u.pulse_company_id) ?? null) : null,
        source: u.source as UpdateView["source"],
        subject: u.subject,
        senderName: u.sender_name,
        senderEmail: u.sender_email,
        bodyText: null,
        status: u.status,
        error: u.error,
        asOf: u.as_of,
        createdAt: u.created_at,
        pendingObservations: [] as ObservationView[],
      } satisfies UpdateView,
    ]),
  );
  for (const o of pending ?? []) {
    const u = updateById.get(o.update_id);
    if (!u) continue;
    u.pendingObservations.push(obsView(o, nameById.get(o.pulse_company_id) ?? ""));
  }
  const reviewUpdates = [...updateById.values()].filter((u) => u.pendingObservations.length > 0);
  const unassigned = [...updateById.values()].filter(
    (u) => !u.companyId && !["failed"].includes(u.status),
  );

  return {
    companies: companyRows,
    reviewUpdates,
    unassigned,
    heatBuiltAt: null,
    updatesAddress: mailbox,
  };
});

// The scope's dedicated updates address, minted lazily on first visit.
export async function getUpdatesAddress(): Promise<string | null> {
  const supabase = await createClient();
  const { context } = await getActiveContext();
  const { data, error } =
    context.kind === "fund"
      ? await supabase.rpc("get_fund_updates_mailbox", { p_fund_id: context.fund.id })
      : await supabase.rpc("ensure_my_updates_mailbox");
  if (error || !data) return null;
  const row = Array.isArray(data) ? data[0] : data;
  const localpart = (row as { localpart?: string } | null)?.localpart;
  if (!localpart) return null;
  const domain = process.env.INBOUND_DOMAIN ?? "vcosai.com";
  return `${localpart}@${domain}`;
}

// The scope's Pulse companies, for the Vista position-to-Pulse link picker.
export async function getPulseCompanies(): Promise<{ id: string; name: string }[]> {
  const supabase = await createClient();
  const scope = await activeScope();
  let query = supabase.from("pulse_companies").select("id, name").order("name");
  query = scope.fundId ? query.eq("fund_id", scope.fundId) : query.is("fund_id", null);
  const { data } = await query;
  return (data ?? []).map((c) => ({ id: c.id, name: c.name }));
}

// ---- per-company workspace -------------------------------------------------------------

export interface LedgerCellView {
  asOf: string;
  value: number;
  unit: string;
  enteredBy: "auto" | "partner";
  restated: boolean;
}

export interface LedgerSeriesView {
  metricKey: string;
  label: string;
  unit: string;
  points: LedgerCellView[]; // oldest -> newest, live rows only
}

export interface DerivedRowView {
  label: string;
  display: string;
  basis: string;
  asOf: string | null;
}

export interface BriefPageView {
  markdown: string | null;
  status: "queued" | "running" | "ready" | "fallback" | "failed";
  weekOf: string;
  builtAt: string | null;
  sourceCount: number;
}

export interface ChaseDraftView {
  subject: string;
  body: string;
  draftedAt: string;
}

export interface PulseCompanyWorkspace {
  company: {
    id: string;
    name: string;
    domain: string | null;
    status: "active" | "paused" | "exited";
    cadence: "monthly" | "quarterly";
    cadenceDueDays: number;
    rightsNotes: string | null;
    founderEmails: string[];
    investedAt: string | null;
    lastUpdateAt: string | null;
    companyProfileId: string | null;
  };
  ledger: LedgerSeriesView[];
  derived: DerivedRowView[];
  dataQuality: string[];
  flags: PulseFlagView[];
  updates: UpdateView[];
  pending: ObservationView[];
  brief: BriefPageView | null;
  chase: ChaseDraftView | null;
  wikiSummary: string | null;
}

export const getPulseCompanyWorkspace = cache(
  async (companyId: string): Promise<PulseCompanyWorkspace | null> => {
    const supabase = await createClient();
    const { data: c } = await supabase
      .from("pulse_companies")
      .select(
        "id, name, domain, status, cadence, cadence_due_days, rights_notes, founder_emails, invested_at, last_update_at, company_profile_id, pulse_company_state(computed, brief_audit_ref), pulse_flags(id, rule_key, severity, details, fired_at, status)",
      )
      .eq("id", companyId)
      .maybeSingle();
    if (!c) return null;

    const [
      { data: ledgerRows },
      { data: updates },
      { data: pending },
      { data: briefPage },
      { data: chase },
      { data: wiki },
    ] = await Promise.all([
      supabase
        .from("pulse_ledger")
        .select("id, metric_key, as_of, value, unit, supersedes_entry_id, entered_by, entered_at")
        .eq("pulse_company_id", companyId),
      supabase
        .from("pulse_updates")
        .select(
          "id, pulse_company_id, source, subject, sender_name, sender_email, body_text, status, error, as_of, created_at",
        )
        .eq("pulse_company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("pulse_observations")
        .select(
          "id, update_id, pulse_company_id, metric_key, value, unit, as_of, period_end, grain, period_status, evidence, review_reason, votes",
        )
        .eq("pulse_company_id", companyId)
        .eq("needs_review", true)
        .is("reviewed_at", null)
        .order("created_at", { ascending: true }),
      supabase
        .from("pulse_brief_pages")
        .select("markdown, status, finished_at, pulse_briefs(week_of)")
        .eq("pulse_company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("pulse_chase_drafts")
        .select("subject, body, created_at")
        .eq("pulse_company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("pulse_company_wiki")
        .select("summary")
        .eq("pulse_company_id", companyId)
        .maybeSingle(),
    ]);

    const state = Array.isArray(c.pulse_company_state)
      ? c.pulse_company_state[0]
      : c.pulse_company_state;
    const computed = (state?.computed as LedgerMathOutput | null) ?? null;
    const audit = ((state?.brief_audit_ref as Record<string, string> | null) ?? {}) as Record<
      string,
      string
    >;

    const rows = (
      (ledgerRows ?? []) as {
        id: string;
        metric_key: string;
        as_of: string;
        value: number;
        unit: string;
        supersedes_entry_id: string | null;
        entered_by: string;
        entered_at: string;
      }[]
    ).map((r) => ({ ...r, value: Number(r.value) }));
    const { live, restatements } = collapseLedger(rows);
    const restatedKeys = new Set(restatements.map((r) => `${r.metricKey}|${r.asOf}`));

    const seriesByKey = new Map<string, LedgerSeriesView>();
    for (const r of live) {
      const s = seriesByKey.get(r.metric_key) ?? {
        metricKey: r.metric_key,
        label:
          computed?.metrics[r.metric_key]?.label ??
          builtInByKey.get(r.metric_key)?.label ??
          r.metric_key,
        unit: r.unit,
        points: [],
      };
      s.points.push({
        asOf: r.as_of,
        value: Number(r.value),
        unit: r.unit,
        enteredBy: r.entered_by === "auto" ? "auto" : "partner",
        restated: restatedKeys.has(`${r.metric_key}|${r.as_of}`),
      });
      seriesByKey.set(r.metric_key, s);
    }
    for (const s of seriesByKey.values()) s.points.sort((a, b) => a.asOf.localeCompare(b.asOf));

    const derived: DerivedRowView[] = (computed?.derived ?? []).map((d) => ({
      label: d.label,
      display: audit[d.key] ?? (d.value == null ? "" : String(d.value)),
      basis: d.basis,
      asOf: d.as_of,
    }));

    const briefRel = briefPage
      ? Array.isArray(briefPage.pulse_briefs)
        ? briefPage.pulse_briefs[0]
        : briefPage.pulse_briefs
      : null;

    return {
      company: {
        id: c.id,
        name: c.name,
        domain: c.domain,
        status: c.status as "active" | "paused" | "exited",
        cadence: c.cadence as "monthly" | "quarterly",
        cadenceDueDays: c.cadence_due_days,
        rightsNotes: c.rights_notes,
        founderEmails: Array.isArray(c.founder_emails)
          ? c.founder_emails.filter((e): e is string => typeof e === "string")
          : [],
        investedAt: c.invested_at,
        lastUpdateAt: c.last_update_at,
        companyProfileId: c.company_profile_id,
      },
      ledger: [...seriesByKey.values()].sort((a, b) => a.label.localeCompare(b.label)),
      derived,
      dataQuality: computed?.data_quality ?? [],
      flags: flagViews(c.pulse_flags as Parameters<typeof flagViews>[0]),
      updates: (
        (updates ?? []) as {
          id: string;
          pulse_company_id: string | null;
          source: string;
          subject: string | null;
          sender_name: string | null;
          sender_email: string | null;
          body_text: string | null;
          status: string;
          error: string | null;
          as_of: string | null;
          created_at: string;
        }[]
      ).map((u) => ({
        id: u.id,
        companyId: u.pulse_company_id,
        companyName: c.name,
        source: u.source as UpdateView["source"],
        subject: u.subject,
        senderName: u.sender_name,
        senderEmail: u.sender_email,
        bodyText: u.body_text,
        status: u.status,
        error: u.error,
        asOf: u.as_of,
        createdAt: u.created_at,
        pendingObservations: [],
      })),
      pending: ((pending ?? []) as Parameters<typeof obsView>[0][]).map((o) => obsView(o, c.name)),
      brief: briefPage
        ? {
            markdown: briefPage.markdown,
            status: briefPage.status as BriefPageView["status"],
            weekOf: briefRel?.week_of ?? "",
            builtAt: briefPage.finished_at,
            sourceCount: (updates ?? []).filter((u) => u.status === "extracted").length,
          }
        : null,
      chase: chase
        ? { subject: chase.subject, body: chase.body, draftedAt: chase.created_at }
        : null,
      wikiSummary: wiki?.summary ?? null,
    };
  },
);
