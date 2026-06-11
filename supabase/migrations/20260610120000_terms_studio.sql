-- =============================================================
-- 0014 Terms Studio — deal execution (term sheets)
-- A term sheet is a first-class entity with its OWN exactly-one-scope pair
-- (user_id XOR fund_id, the api_keys/intake convention): a sheet can be analyzed
-- standalone (cold upload, no deal yet) by both solo and fund accounts, and
-- OPTIONALLY linked to a company_profiles row to unlock DD/valuation-seeded
-- drafting. Drafted counters are themselves term_sheets (side='issued') pointing
-- back at the analyzed sheet via counter_to_term_sheet_id.
--
-- All child tables are written by the SERVICE ROLE (the terms worker / server
-- actions); clients only SELECT, scoped through private.term_sheet_in_scope
-- (same anti-recursion pattern as private.dd_run_in_scope). Conventions from
-- 20260604120000_clarity_diligence.sql: text+CHECK statuses, jsonb for AI
-- fields, partial indexes on nullable scope columns, set_updated_at trigger,
-- ENABLE (never FORCE) RLS, (select ...)-wrapped helpers in policies.
--
-- Tables: term_sheets, term_sheet_clauses, ts_runs, ts_run_steps,
--         term_simulations. Alters: generated_documents.kind += 'term_sheet'.
-- =============================================================

-- ---------- term_sheets --------------------------------------
create table public.term_sheets (
  id                       uuid primary key default gen_random_uuid(),
  user_id                  uuid references public.profiles (id) on delete cascade,
  fund_id                  uuid references public.funds (id) on delete cascade,
  company_profile_id       uuid references public.company_profiles (id) on delete set null,
  counter_to_term_sheet_id uuid references public.term_sheets (id) on delete set null,
  side                     text not null default 'received'
                             check (side in ('received', 'issued')),
  source                   text not null default 'upload'
                             check (source in ('upload', 'paste', 'data_room', 'drafted')),
  clarity_document_id      uuid references public.clarity_documents (id) on delete set null,
  generated_document_id    uuid references public.generated_documents (id) on delete set null,
  title                    text,                                -- sanitized; may derive from document text
  status                   text not null default 'processing'
                             check (status in ('processing', 'ready', 'failed')),
  norms_version            text,                                -- e.g. 'venture-deals.2026-06'
  summary                  jsonb not null default '{}'::jsonb,  -- verdict line, counts, headline dollar impact
  injection_detected       boolean not null default false,
  error                    text,
  created_by               uuid references public.profiles (id) on delete set null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint term_sheets_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

create index term_sheets_user_idx    on public.term_sheets (user_id) where user_id is not null;
create index term_sheets_fund_idx    on public.term_sheets (fund_id) where fund_id is not null;
create index term_sheets_profile_idx on public.term_sheets (company_profile_id)
  where company_profile_id is not null;
create index term_sheets_status_idx  on public.term_sheets (status);

alter table public.term_sheets enable row level security;

create trigger term_sheets_set_updated_at
  before update on public.term_sheets
  for each row execute function public.set_updated_at();

-- See your own personal sheets, or your funds' sheets.
create policy term_sheets_select on public.term_sheets
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );
-- No client write policy: ingest/draft/run state is service-role only.

-- ---------- term_sheet_in_scope (term_sheets now exists) ----------
-- "Is this term sheet visible to the current user?" — the parent-scope check for
-- every child table that carries term_sheet_id.
create or replace function private.term_sheet_in_scope(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.term_sheets ts
    where ts.id = p_id
      and ( ts.user_id = (select auth.uid()) or ts.fund_id in (select private.user_fund_ids()) )
  );
$$;

revoke all     on function private.term_sheet_in_scope(uuid) from public;
grant  execute on function private.term_sheet_in_scope(uuid) to authenticated;

-- ---------- term_sheet_clauses -------------------------------
-- One row per taxonomy clause per sheet: the verified Cell (value + status +
-- verbatim evidence), the code-normalized value, and the DETERMINISTIC severity
-- from norms.ts assess() — severity is never model output.
create table public.term_sheet_clauses (
  id            uuid primary key default gen_random_uuid(),
  term_sheet_id uuid not null references public.term_sheets (id) on delete cascade,
  clause_key    text not null check (clause_key in (
                  'valuation_pre_money', 'valuation_post_money',
                  'liquidation_preference_multiple', 'liquidation_preference_seniority',
                  'participation', 'participation_cap', 'dividends',
                  'anti_dilution_type', 'anti_dilution_carveouts',
                  'option_pool', 'option_pool_timing',
                  'vesting', 'acceleration',
                  'board_composition', 'protective_provisions',
                  'drag_along', 'co_sale', 'rofr_pro_rata',
                  'registration_rights', 'information_rights', 'redemption_rights',
                  'pay_to_play', 'no_shop', 'conditions_precedent', 'legal_fees'
                )),
  clause_group  text not null check (clause_group in ('economics', 'control', 'other')),
  cell          jsonb not null default '{}'::jsonb,  -- { value, status, confidence, evidence, sourceRef }
  normalized    jsonb,                               -- code-coerced typed value for math/benchmark
  severity      text not null default 'ok'
                  check (severity in ('ok', 'info', 'caution', 'red_flag')),
  walk_away     boolean not null default false,
  explanation   text,                                -- plain-English clause explanation (analysis side)
  rationale     text,                                -- clause rationale (drafting side)
  needs_review  boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint term_sheet_clauses_sheet_clause_uniq unique (term_sheet_id, clause_key)
);

create index term_sheet_clauses_sheet_idx on public.term_sheet_clauses (term_sheet_id);

alter table public.term_sheet_clauses enable row level security;

create trigger term_sheet_clauses_set_updated_at
  before update on public.term_sheet_clauses
  for each row execute function public.set_updated_at();

create policy term_sheet_clauses_select on public.term_sheet_clauses
  for select to authenticated
  using ( (select private.term_sheet_in_scope(term_sheet_id)) );
-- No client write policy: service role only.

-- ---------- ts_runs (one analysis/draft/playbook run) --------
create table public.ts_runs (
  id            uuid primary key default gen_random_uuid(),
  term_sheet_id uuid not null references public.term_sheets (id) on delete cascade,
  kind          text not null check (kind in ('analysis', 'draft', 'playbook')),
  status        text not null default 'queued'
                  check (status in ('queued', 'running', 'succeeded', 'failed', 'canceled')),
  config        jsonb not null default '{}'::jsonb,
  report        jsonb,                                -- playbook / critic output; clause data lives in term_sheet_clauses
  model         text,
  error         text,
  created_by    uuid references public.profiles (id) on delete set null,
  started_at    timestamptz,
  finished_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index ts_runs_sheet_idx  on public.ts_runs (term_sheet_id);
create index ts_runs_status_idx on public.ts_runs (status);
-- At most one active run per sheet per kind — idempotency for the kick.
create unique index ts_runs_active_uniq on public.ts_runs (term_sheet_id, kind)
  where status in ('queued', 'running');

alter table public.ts_runs enable row level security;

create trigger ts_runs_set_updated_at
  before update on public.ts_runs
  for each row execute function public.set_updated_at();

create policy ts_runs_select on public.ts_runs
  for select to authenticated
  using ( (select private.term_sheet_in_scope(term_sheet_id)) );
-- No client write policy: the worker (service role) owns run state.

-- ---------- ts_run_in_scope (ts_runs now exists) ----------
create or replace function private.ts_run_in_scope(p_run_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.ts_runs r
    join public.term_sheets ts on ts.id = r.term_sheet_id
    where r.id = p_run_id
      and ( ts.user_id = (select auth.uid()) or ts.fund_id in (select private.user_fund_ids()) )
  );
$$;

revoke all     on function private.ts_run_in_scope(uuid) from public;
grant  execute on function private.ts_run_in_scope(uuid) to authenticated;

-- ---------- ts_run_steps (per-stage progress + findings) -----
-- Live progress AND audit trail; powers the run-timeline UI. One row per
-- pipeline stage (extract, benchmark, explain_economics, ..., critic).
create table public.ts_run_steps (
  id           uuid primary key default gen_random_uuid(),
  run_id       uuid not null references public.ts_runs (id) on delete cascade,
  step         text not null,
  status       text not null default 'queued'
                 check (status in ('queued', 'running', 'succeeded', 'failed')),
  title        text,
  summary      text,
  findings     jsonb not null default '{}'::jsonb,
  tool_log     jsonb not null default '[]'::jsonb,
  tokens       int,
  error        text,
  started_at   timestamptz,
  finished_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index ts_run_steps_run_idx on public.ts_run_steps (run_id);

alter table public.ts_run_steps enable row level security;

create trigger ts_run_steps_set_updated_at
  before update on public.ts_run_steps
  for each row execute function public.set_updated_at();

create policy ts_run_steps_select on public.ts_run_steps
  for select to authenticated
  using ( (select private.ts_run_in_scope(run_id)) );
-- No client write policy: service role only.

-- ---------- term_simulations ---------------------------------
-- Deterministic economics: ONE row per sheet per kind holding the full
-- precomputed grid (every exit point x every toggle bitmask) from a single E2B
-- run, so the simulator UI scrubs client-side with zero latency. All numbers
-- are Python output; narrative_templates are code-built sentences keyed to the
-- grid (crossover values etc.) — never free model arithmetic.
create table public.term_simulations (
  id                  uuid primary key default gen_random_uuid(),
  term_sheet_id       uuid not null references public.term_sheets (id) on delete cascade,
  kind                text not null check (kind in ('waterfall_grid', 'dilution_cascade')),
  inputs              jsonb not null default '{}'::jsonb,
  outputs             jsonb not null default '{}'::jsonb,
  narrative_templates jsonb not null default '{}'::jsonb,
  error               text,
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint term_simulations_sheet_kind_uniq unique (term_sheet_id, kind)
);

create index term_simulations_sheet_idx on public.term_simulations (term_sheet_id);

alter table public.term_simulations enable row level security;

create trigger term_simulations_set_updated_at
  before update on public.term_simulations
  for each row execute function public.set_updated_at();

create policy term_simulations_select on public.term_simulations
  for select to authenticated
  using ( (select private.term_sheet_in_scope(term_sheet_id)) );
-- No client write policy: computed + written by the simulator server action (service role).

-- ---------- generated_documents: allow term sheets -----------
alter table public.generated_documents
  drop constraint generated_documents_kind_check;
alter table public.generated_documents
  add constraint generated_documents_kind_check
  check (kind in ('memo', 'mou', 'loi', 'valuation_model', 'term_sheet', 'other'));
