-- =============================================================
-- 0011 Clarity due-diligence workspace
-- The "investment" under diligence IS the existing company_profiles row at
-- status='diligence' (no separate investments table). These child tables FK to
-- company_profiles and are written by the SERVICE ROLE (the DD worker / upload &
-- valuation server actions), so there is no client write policy — clients only
-- SELECT, scoped through private.* SECURITY DEFINER helpers (same anti-recursion
-- pattern as inbound_attachments -> private.message_in_scope). Mirrors the
-- theses/company_profiles conventions: text+CHECK status, jsonb for AI/extensible
-- fields, partial indexes on nullable scope columns, set_updated_at trigger,
-- ENABLE (never FORCE) RLS, (select ...)-wrapped helpers in policies.
--
-- Tables: clarity_documents, dd_runs, dd_run_steps, valuations.
-- Bucket:  clarity-documents (private; service-role upload, signed-URL download).
-- NOTE: `language sql` function bodies are validated against referenced tables at
-- CREATE time, so each scope helper is defined AFTER the table it reads exists.
-- =============================================================

-- ---------- company_profile_in_scope (parent already exists) ----------
-- "Is this company_profile visible to the current user?" — the parent-scope check
-- for every Clarity child table that carries company_profile_id.
create or replace function private.company_profile_in_scope(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.company_profiles cp
    where cp.id = p_id
      and ( cp.user_id = (select auth.uid()) or cp.fund_id in (select private.user_fund_ids()) )
  );
$$;

revoke all     on function private.company_profile_in_scope(uuid) from public;
grant  execute on function private.company_profile_in_scope(uuid) to authenticated;

-- ---------- clarity_documents -------------------------------
-- Data-room + manual research docs uploaded on the investment screen. Parsed to
-- markdown (LlamaParse) so DD subagents can ground claims in the actual files.
create table public.clarity_documents (
  id                 uuid primary key default gen_random_uuid(),
  company_profile_id uuid not null references public.company_profiles (id) on delete cascade,
  kind               text not null default 'data_room'
                       check (kind in ('data_room', 'research', 'other')),
  filename           text,
  content_type       text,
  content_length     bigint,
  storage_path       text,  -- file in the clarity-documents bucket
  parse_status       text not null default 'queued'
                       check (parse_status in ('queued', 'parsing', 'parsed', 'skipped', 'failed')),
  markdown           text,  -- LlamaParse output (grounding text)
  source             text not null default 'upload'
                       check (source in ('upload', 'email')),
  error              text,
  created_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index clarity_documents_profile_idx on public.clarity_documents (company_profile_id);
create index clarity_documents_parse_idx   on public.clarity_documents (parse_status);

alter table public.clarity_documents enable row level security;

create trigger clarity_documents_set_updated_at
  before update on public.clarity_documents
  for each row execute function public.set_updated_at();

create policy clarity_documents_select on public.clarity_documents
  for select to authenticated
  using ( (select private.company_profile_in_scope(company_profile_id)) );
-- No client write policy: uploads/deletes go through service-role server actions.

-- ---------- dd_runs (one due-diligence report run) ----------
create table public.dd_runs (
  id                 uuid primary key default gen_random_uuid(),
  company_profile_id uuid not null references public.company_profiles (id) on delete cascade,
  status             text not null default 'queued'
                       check (status in ('queued', 'running', 'succeeded', 'failed', 'canceled')),
  stage              text,                                -- pre-seed | seed | series-a | series-b+ ...
  config             jsonb not null default '{}'::jsonb,  -- { workstreams: [...], autonomy, ... }
  report             jsonb,                               -- the assembled IC memo + missingInputs[]
  model              text,
  error              text,
  created_by         uuid references public.profiles (id) on delete set null,
  started_at         timestamptz,
  finished_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index dd_runs_profile_idx on public.dd_runs (company_profile_id);
create index dd_runs_status_idx  on public.dd_runs (status);
-- At most one active run per investment (queued/running) — idempotency for the kick.
create unique index dd_runs_active_uniq on public.dd_runs (company_profile_id)
  where status in ('queued', 'running');

alter table public.dd_runs enable row level security;

create trigger dd_runs_set_updated_at
  before update on public.dd_runs
  for each row execute function public.set_updated_at();

create policy dd_runs_select on public.dd_runs
  for select to authenticated
  using ( (select private.company_profile_in_scope(company_profile_id)) );
-- No client write policy: the worker (service role) owns run state.

-- ---------- dd_run_in_scope (dd_runs now exists) ----------
-- "Is this dd_run visible?" — for dd_run_steps, which only carry run_id.
create or replace function private.dd_run_in_scope(p_run_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.dd_runs r
    join public.company_profiles cp on cp.id = r.company_profile_id
    where r.id = p_run_id
      and ( cp.user_id = (select auth.uid()) or cp.fund_id in (select private.user_fund_ids()) )
  );
$$;

revoke all     on function private.dd_run_in_scope(uuid) from public;
grant  execute on function private.dd_run_in_scope(uuid) to authenticated;

-- ---------- dd_run_steps (per-workstream progress + findings) ----------
-- Live progress AND the claim-ledger audit trail. One row per specialist subagent.
create table public.dd_run_steps (
  id           uuid primary key default gen_random_uuid(),
  run_id       uuid not null references public.dd_runs (id) on delete cascade,
  workstream   text not null,                          -- 'market' | 'team' | 'financials' | 'competitive' | ...
  status       text not null default 'queued'
                 check (status in ('queued', 'running', 'succeeded', 'failed')),
  title        text,
  summary      text,
  findings     jsonb not null default '{}'::jsonb,      -- { claims:[{claim,evidence,source,confidence}], redFlags:[], openItems:[] }
  tool_log     jsonb not null default '[]'::jsonb,
  tokens       int,
  error        text,
  started_at   timestamptz,
  finished_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index dd_run_steps_run_idx on public.dd_run_steps (run_id);

alter table public.dd_run_steps enable row level security;

create trigger dd_run_steps_set_updated_at
  before update on public.dd_run_steps
  for each row execute function public.set_updated_at();

create policy dd_run_steps_select on public.dd_run_steps
  for select to authenticated
  using ( (select private.dd_run_in_scope(run_id)) );
-- No client write policy: service role only.

-- ---------- valuations --------------------------------------
-- Results of a valuation method run in E2B (DCF, VC method, SAFE, waterfall, ...).
create table public.valuations (
  id                 uuid primary key default gen_random_uuid(),
  company_profile_id uuid not null references public.company_profiles (id) on delete cascade,
  method             text not null,                       -- 'dcf' | 'vc_method' | 'berkus' | ...
  stage              text,
  inputs             jsonb not null default '{}'::jsonb,
  outputs            jsonb not null default '{}'::jsonb,
  error              text,
  created_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index valuations_profile_idx on public.valuations (company_profile_id);

alter table public.valuations enable row level security;

create trigger valuations_set_updated_at
  before update on public.valuations
  for each row execute function public.set_updated_at();

create policy valuations_select on public.valuations
  for select to authenticated
  using ( (select private.company_profile_in_scope(company_profile_id)) );
-- No client write policy: computed + written by the valuation server action (service role).

-- ---------- storage bucket ----------------------------------
-- Private bucket; access only via server-minted signed URLs (service role uploads
-- + downloads; signed URLs for the UI). No storage.objects policy => locked down.
-- Holds both uploads (.../uploads/) and generated docs (.../generated/, Phase 4).
insert into storage.buckets (id, name, public)
values ('clarity-documents', 'clarity-documents', false)
on conflict (id) do nothing;
