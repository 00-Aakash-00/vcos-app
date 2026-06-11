-- =============================================================
-- 0016 Flow v2 — thesis-match scoring ("scored and routed")
-- One row per company profile in deal_scores: simultaneously the RESULT row
-- and the RUN-STATE row (a score run is a few cheap stages; a ts_runs/steps
-- clone would be ceremony — content-fingerprint no-ops make whole-run
-- restarts free). The score measures fit with the scope's OWN stated thesis;
-- the number is computed deterministically in code from grounded
-- per-dimension assessments (the norms.ts assess() doctrine: severity is
-- never model output). The partner decides; the system ranks and explains.
--
-- Writes are SERVICE ROLE only (the scoring worker); clients only SELECT,
-- with the same scope predicate as company_profiles. Conventions from
-- 20260610120000_terms_studio.sql: text+CHECK statuses, jsonb for AI fields,
-- partial indexes on nullable scope columns, set_updated_at trigger,
-- ENABLE (never FORCE) RLS, (select ...)-wrapped helpers in policies.
--
-- Tables: deal_scores. Alters: company_profiles.assigned_to (manual routing).
-- =============================================================

-- ---------- deal_scores --------------------------------------
create table public.deal_scores (
  id                  uuid primary key default gen_random_uuid(),
  company_profile_id  uuid not null references public.company_profiles (id) on delete cascade,
  -- Scope pair denormalized from the profile (the term_sheets convention) so
  -- RLS and sweeps never need a join.
  user_id             uuid references public.profiles (id) on delete cascade,
  fund_id             uuid references public.funds (id) on delete cascade,
  thesis_id           uuid references public.theses (id) on delete set null,
  -- queued/running = run state; scored/insufficient = terminal results;
  -- stale = thesis changed, old number still shown dimmed while rescoring;
  -- failed = run exhausted (drawer offers Retry, cron re-claims).
  status              text not null default 'queued'
                        check (status in ('queued', 'running', 'scored', 'insufficient', 'stale', 'failed')),
  score               int check (score between 0 and 100),  -- null unless scored; CODE-computed only
  band                text check (band in ('strong', 'good', 'partial', 'outside', 'conflict')),
  coverage_pct        int not null default 0,               -- share of rubric weight with a known verdict
  summary_line        text,                                  -- code-built band copy, never model output
  dimensions          jsonb not null default '[]'::jsonb,    -- DimensionAssessment[] (verified quotes inside)
  anti_thesis         jsonb not null default '{}'::jsonb,    -- { conflicts: [...], possible: [...] }
  rationale           text,                                  -- sanitized, citation-audited prose
  pass_note           text,                                  -- last drafted pass email (copy-only, never sent)
  pass_note_at        timestamptz,
  rubric_version      text,                                  -- e.g. 'thesis-fit.2026-06'
  model               text,
  -- Content fingerprints (sha256 over stable-stringified scoring-relevant
  -- content). A score is a cache of f(profile, thesis, rubric); drift in any
  -- fingerprint re-queues the row. Strictly better than updated_at fences:
  -- timestamp churn without content change is a no-op.
  thesis_fingerprint  text,
  profile_fingerprint text,
  error               text,
  started_at          timestamptz,                           -- atomic-claim fence (the ts_runs pattern)
  finished_at         timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint deal_scores_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

-- One score per deal, forever (re-scored in place). The unique index turns a
-- duplicate enqueue into a 23505 treated as "already queued".
create unique index deal_scores_profile_uniq on public.deal_scores (company_profile_id);
create index deal_scores_status_idx on public.deal_scores (status);
create index deal_scores_user_idx   on public.deal_scores (user_id) where user_id is not null;
create index deal_scores_fund_idx   on public.deal_scores (fund_id) where fund_id is not null;

alter table public.deal_scores enable row level security;

create trigger deal_scores_set_updated_at
  before update on public.deal_scores
  for each row execute function public.set_updated_at();

-- See your own personal deals' scores, or your funds' (same predicate as
-- company_profiles_select, viewers included).
create policy deal_scores_select on public.deal_scores
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );
-- No client write policy: the scoring worker (service role) owns all writes.

-- ---------- company_profiles.assigned_to ---------------------
-- Manual routing: a fund member a deal is assigned to. Written through the
-- existing company_profiles_update policy (owner or fund member >= member).
alter table public.company_profiles
  add column assigned_to uuid references public.profiles (id) on delete set null;
