-- =============================================================
-- 0017 Pulse — the portfolio heartbeat
-- Founder updates arrive on a DEDICATED per-scope updates mailbox
-- (acme-ventures-updates@…), flow through K=3 voted KPI extraction into
-- Cell-shaped observations, and only partner-confirmed (or policy-cleared)
-- values enter the append-only ledger. All math (deltas, run rates, runway)
-- is computed in E2B; flags come from a pure-code rule engine; the Monday
-- brief is citation- and numeral-audited prose. AI assists, the VC decides.
--
-- Conventions from 20260611120000_flow_scoring.sql: text+CHECK statuses,
-- jsonb for AI fields, denormalized scope pair with num_nonnulls()=1,
-- partial indexes on nullable scope columns, set_updated_at trigger,
-- ENABLE (never FORCE) RLS, (select ...)-wrapped helpers, clients SELECT
-- only — every write goes through the service role inside scope-checked
-- server actions / workers.
--
-- Alters: mailboxes.purpose ('deals'|'updates') + purpose-aware minting;
--         company_profiles.status += 'in_portfolio' (terminal promotion).
-- Tables: pulse_companies, pulse_metrics, pulse_metric_aliases,
--         pulse_updates, pulse_update_files, pulse_observations,
--         pulse_ledger, pulse_company_state, pulse_flags,
--         pulse_company_wiki, pulse_briefs, pulse_brief_pages,
--         pulse_chase_drafts. Bucket: pulse-updates.
-- =============================================================

-- ---------- mailboxes: one address per (scope, purpose) ------
-- The deal inbox and the updates inbox are SEPARATE addresses so webhook
-- routing stays deterministic string work (never a classifier). Existing
-- rows become purpose='deals'; updates mailboxes are minted lazily on the
-- first /pulse visit (no backfill — funds that never open Pulse never
-- claim localparts).
alter table public.mailboxes
  add column purpose text not null default 'deals'
    check (purpose in ('deals', 'updates'));

-- One mailbox per scope becomes one mailbox per (scope, purpose).
drop index if exists public.mailboxes_user_uniq;
drop index if exists public.mailboxes_fund_uniq;
create unique index mailboxes_user_purpose_uniq
  on public.mailboxes (user_id, purpose) where user_id is not null;
create unique index mailboxes_fund_purpose_uniq
  on public.mailboxes (fund_id, purpose) where fund_id is not null;

-- Purpose-aware minting. The 3-arg claim_mailbox is replaced by a 4-arg
-- version (default 'deals') so the existing ensure_* call sites resolve
-- unchanged; their scope-lookup queries are re-created purpose-scoped.
drop function if exists private.claim_mailbox(uuid, uuid, text);

create function private.claim_mailbox(p_user_id uuid, p_fund_id uuid, p_base text, p_purpose text default 'deals')
returns public.mailboxes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base      text;
  v_candidate text;
  v_n         int := 0;
  v_row       public.mailboxes;
begin
  v_base := coalesce(nullif(p_base, ''), case when p_user_id is not null then 'user' else 'fund' end);
  loop
    v_candidate := case when v_n = 0 then v_base else v_base || v_n::text end;
    begin
      insert into public.mailboxes (user_id, fund_id, localpart, purpose)
      values (p_user_id, p_fund_id, v_candidate, p_purpose)
      returning * into v_row;
      return v_row;
    exception when unique_violation then
      -- Either the (scope, purpose) already has a mailbox (return it), or the
      -- localpart is taken by someone else (bump the suffix and retry).
      if p_user_id is not null then
        select * into v_row from public.mailboxes
          where user_id = p_user_id and purpose = p_purpose;
        if found then return v_row; end if;
      elsif p_fund_id is not null then
        select * into v_row from public.mailboxes
          where fund_id = p_fund_id and purpose = p_purpose;
        if found then return v_row; end if;
      end if;
      v_n := v_n + 1;
      if v_n > 100000 then
        raise exception 'mailbox localpart space exhausted for base %', v_base;
      end if;
    end;
  end loop;
end;
$$;

-- Re-create the deals ensure functions with purpose-scoped lookups (their
-- behavior is otherwise unchanged; claim_mailbox defaults to 'deals').
create or replace function private.ensure_personal_mailbox(p_user_id uuid)
returns public.mailboxes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.mailboxes;
  v_name text;
  v_base text;
begin
  select * into v_row from public.mailboxes
    where user_id = p_user_id and purpose = 'deals';
  if found then return v_row; end if;

  select coalesce(nullif(trim(full_name), ''), split_part(email, '@', 1))
    into v_name from public.profiles where id = p_user_id;
  v_base := private.compute_localpart(coalesce(v_name, ''), 'personal');
  return private.claim_mailbox(p_user_id, null, v_base);
end;
$$;

create or replace function private.ensure_fund_mailbox(p_fund_id uuid)
returns public.mailboxes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.mailboxes;
  v_name text;
  v_base text;
begin
  select * into v_row from public.mailboxes
    where fund_id = p_fund_id and purpose = 'deals';
  if found then return v_row; end if;

  select name into v_name from public.funds where id = p_fund_id;
  v_base := private.compute_localpart(coalesce(v_name, ''), 'fund');
  return private.claim_mailbox(null, p_fund_id, v_base);
end;
$$;

-- Updates mailboxes: same machinery, '-updates' suffix on the same base
-- (aharish-updates@…, acme-ventures-updates@…). Suffix applied here, not in
-- claim_mailbox, so collision bumps land AFTER it (acme-ventures-updates1).
create or replace function private.ensure_personal_updates_mailbox(p_user_id uuid)
returns public.mailboxes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.mailboxes;
  v_name text;
  v_base text;
begin
  select * into v_row from public.mailboxes
    where user_id = p_user_id and purpose = 'updates';
  if found then return v_row; end if;

  select coalesce(nullif(trim(full_name), ''), split_part(email, '@', 1))
    into v_name from public.profiles where id = p_user_id;
  v_base := coalesce(private.compute_localpart(coalesce(v_name, ''), 'personal'), 'user') || '-updates';
  return private.claim_mailbox(p_user_id, null, v_base, 'updates');
end;
$$;

create or replace function private.ensure_fund_updates_mailbox(p_fund_id uuid)
returns public.mailboxes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row  public.mailboxes;
  v_name text;
  v_base text;
begin
  select * into v_row from public.mailboxes
    where fund_id = p_fund_id and purpose = 'updates';
  if found then return v_row; end if;

  select name into v_name from public.funds where id = p_fund_id;
  v_base := coalesce(private.compute_localpart(coalesce(v_name, ''), 'fund'), 'fund') || '-updates';
  return private.claim_mailbox(null, p_fund_id, v_base, 'updates');
end;
$$;

-- Authenticated RPCs mirroring ensure_my_mailbox / get_fund_mailbox.
create or replace function public.ensure_my_updates_mailbox()
returns public.mailboxes
language plpgsql
security definer
set search_path = ''
as $$
declare v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  return private.ensure_personal_updates_mailbox(v_uid);
end;
$$;

revoke all     on function public.ensure_my_updates_mailbox() from public;
grant  execute on function public.ensure_my_updates_mailbox() to authenticated;

create or replace function public.get_fund_updates_mailbox(p_fund_id uuid)
returns public.mailboxes
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_fund_member(p_fund_id, 'viewer')) then
    raise exception 'Not a member of this fund' using errcode = '42501';
  end if;
  return private.ensure_fund_updates_mailbox(p_fund_id);
end;
$$;

revoke all     on function public.get_fund_updates_mailbox(uuid) from public;
grant  execute on function public.get_fund_updates_mailbox(uuid) to authenticated;

-- ---------- company_profiles: terminal promotion state -------
-- 'in_portfolio' removes a profile from Flow scoring and deal routing once
-- it is promoted into Pulse. One-way; re-promotion is a no-op in the action.
alter table public.company_profiles
  drop constraint company_profiles_status_check;
alter table public.company_profiles
  add constraint company_profiles_status_check
    check (status in ('extracting', 'extracted', 'reviewing', 'diligence', 'passed', 'failed', 'in_portfolio'));

-- ---------- pulse_companies ----------------------------------
-- One row per tracked portfolio company. Promoted from a company_profile
-- (provenance FK) or created directly. founder_emails is the deterministic
-- routing key for the updates mailbox.
create table public.pulse_companies (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid references public.profiles (id) on delete cascade,
  fund_id            uuid references public.funds (id)    on delete cascade,
  company_profile_id uuid references public.company_profiles (id) on delete set null,
  name               text not null,
  domain             text,                                  -- lowercased in app code
  founder_emails     jsonb not null default '[]'::jsonb,    -- ["jane@acme.com", ...]
  status             text not null default 'active'
                       check (status in ('active', 'paused', 'exited')),
  cadence            text not null default 'monthly'
                       check (cadence in ('monthly', 'quarterly')),
  cadence_due_days   int  not null default 45,              -- Ch. III delivery window
  rights_notes       text,                                  -- negotiated information rights
  invested_at        date,
  last_update_at     timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint pulse_companies_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

create unique index pulse_companies_profile_uniq
  on public.pulse_companies (company_profile_id) where company_profile_id is not null;
create index pulse_companies_user_idx on public.pulse_companies (user_id) where user_id is not null;
create index pulse_companies_fund_idx on public.pulse_companies (fund_id) where fund_id is not null;
create index pulse_companies_status_idx on public.pulse_companies (status);

alter table public.pulse_companies enable row level security;

create trigger pulse_companies_set_updated_at
  before update on public.pulse_companies
  for each row execute function public.set_updated_at();

create policy pulse_companies_select on public.pulse_companies
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );
-- No client write policy: service-role writes via scope-checked actions.

-- "Is this pulse company visible to the current user?" — the parent-scope
-- check for every child table that carries pulse_company_id.
create or replace function private.pulse_company_in_scope(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.pulse_companies pc
    where pc.id = p_id
      and ( pc.user_id = (select auth.uid()) or pc.fund_id in (select private.user_fund_ids()) )
  );
$$;

revoke all     on function private.pulse_company_in_scope(uuid) from public;
grant  execute on function private.pulse_company_in_scope(uuid) to authenticated;

-- ---------- pulse_metrics (fund customs) ---------------------
-- Built-in metrics (ARR, burn, cash, …) live in code (src/lib/pulse/metrics.ts)
-- and version with it; this table holds per-scope custom metrics and edits.
-- Retiring never deletes data — retired keys just leave the extraction prompt.
create table public.pulse_metrics (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid references public.profiles (id) on delete cascade,
  fund_id                uuid references public.funds (id)    on delete cascade,
  key                    text not null check (key ~ '^[a-z][a-z0-9_]*$'),
  label                  text not null,
  unit                   text not null check (unit in ('usd', 'pct', 'count', 'months')),
  kind                   text not null default 'point_in_time'
                           check (kind in ('point_in_time', 'flow')),
  direction              text not null default 'up'
                           check (direction in ('up', 'down')),  -- which way is good
  aliases                jsonb not null default '[]'::jsonb,
  status                 text not null default 'active'
                           check (status in ('active', 'retired')),
  retired_at             timestamptz,
  delta_review_threshold numeric not null default 0.3,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint pulse_metrics_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

create unique index pulse_metrics_user_key_uniq
  on public.pulse_metrics (user_id, key) where user_id is not null;
create unique index pulse_metrics_fund_key_uniq
  on public.pulse_metrics (fund_id, key) where fund_id is not null;

alter table public.pulse_metrics enable row level security;

create trigger pulse_metrics_set_updated_at
  before update on public.pulse_metrics
  for each row execute function public.set_updated_at();

create policy pulse_metrics_select on public.pulse_metrics
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );

-- ---------- pulse_metric_aliases ------------------------------
-- Partner corrections teach aliases. Company-scoped (pulse_company_id set)
-- beats fund-scoped (null) beats built-ins — one company's idiom never
-- contaminates another's extraction.
create table public.pulse_metric_aliases (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid references public.profiles (id) on delete cascade,
  fund_id          uuid references public.funds (id)    on delete cascade,
  pulse_company_id uuid references public.pulse_companies (id) on delete cascade,
  alias_norm       text not null,   -- lowercased, whitespace-collapsed
  metric_key       text not null,
  taught_by        uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  constraint pulse_metric_aliases_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

-- One mapping per (scope, company, alias); NULLS NOT DISTINCT folds the
-- fund-level (company null) rows into the same namespace.
create unique index pulse_metric_aliases_uniq
  on public.pulse_metric_aliases (user_id, fund_id, pulse_company_id, alias_norm)
  nulls not distinct;
create index pulse_metric_aliases_company_idx
  on public.pulse_metric_aliases (pulse_company_id) where pulse_company_id is not null;

alter table public.pulse_metric_aliases enable row level security;

create policy pulse_metric_aliases_select on public.pulse_metric_aliases
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );

-- ---------- pulse_updates ------------------------------------
-- One row per founder update: run-state and result together (the deal_scores
-- doctrine). pulse_company_id null = unassigned (awaiting partner
-- attribution on /pulse). content_fingerprint dedupes the same update
-- forwarded twice — the second forward lands in sightings, minting nothing.
create table public.pulse_updates (
  id                       uuid primary key default gen_random_uuid(),
  pulse_company_id         uuid references public.pulse_companies (id) on delete cascade,
  user_id                  uuid references public.profiles (id) on delete cascade,
  fund_id                  uuid references public.funds (id)    on delete cascade,
  message_id               uuid references public.inbound_messages (id) on delete set null,
  source                   text not null default 'email'
                             check (source in ('email', 'forward', 'upload', 'backfill')),
  as_of                    date,                              -- the period the update reports on
  subject                  text,
  body_text                text,                              -- copied at intake; survives message deletion
  sender_name              text,
  sender_email             text,                              -- original sender from reconstructChain
  sightings                jsonb not null default '[]'::jsonb, -- [{messageId, forwardedBy, at}]
  content_fingerprint      text not null,
  metrics_snapshot_version timestamptz,                       -- dictionary eligibility stamp
  status                   text not null default 'received'
                             check (status in ('received', 'parsing', 'parsed', 'extracting',
                                               'extracted', 'extraction_stuck', 'failed')),
  extraction_attempt_count int  not null default 0,
  extraction               jsonb,                             -- {model, counts, notes}
  error                    text,
  started_at               timestamptz,                       -- atomic-claim fence
  finished_at              timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint pulse_updates_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

create unique index pulse_updates_message_uniq
  on public.pulse_updates (message_id) where message_id is not null;
create unique index pulse_updates_user_fp_uniq
  on public.pulse_updates (user_id, content_fingerprint) where user_id is not null;
create unique index pulse_updates_fund_fp_uniq
  on public.pulse_updates (fund_id, content_fingerprint) where fund_id is not null;
create index pulse_updates_company_idx
  on public.pulse_updates (pulse_company_id, created_at desc) where pulse_company_id is not null;
create index pulse_updates_status_idx on public.pulse_updates (status);
create index pulse_updates_user_idx on public.pulse_updates (user_id) where user_id is not null;
create index pulse_updates_fund_idx on public.pulse_updates (fund_id) where fund_id is not null;

alter table public.pulse_updates enable row level security;

create trigger pulse_updates_set_updated_at
  before update on public.pulse_updates
  for each row execute function public.set_updated_at();

create policy pulse_updates_select on public.pulse_updates
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );

-- Scope check for child tables that only carry update_id.
create or replace function private.pulse_update_in_scope(p_update_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.pulse_updates u
    where u.id = p_update_id
      and ( u.user_id = (select auth.uid()) or u.fund_id in (select private.user_fund_ids()) )
  );
$$;

revoke all     on function private.pulse_update_in_scope(uuid) from public;
grant  execute on function private.pulse_update_in_scope(uuid) to authenticated;

-- ---------- pulse_update_files -------------------------------
-- Files attached to manual/backfill uploads (email attachments stay in
-- inbound_attachments). content_fingerprint is indexed (not globally unique
-- — the same file may legitimately exist in two scopes); the parse
-- orchestrator dedupes within the company and marks repeats 'skipped'.
create table public.pulse_update_files (
  id                  uuid primary key default gen_random_uuid(),
  update_id           uuid not null references public.pulse_updates (id) on delete cascade,
  filename            text,
  content_type        text,
  content_length      bigint,
  storage_path        text,        -- file in the pulse-updates bucket
  content_fingerprint text not null,
  parse_status        text not null default 'queued'
                        check (parse_status in ('queued', 'parsing', 'parsed', 'skipped', 'failed')),
  parse_job_id        text,        -- LlamaParse job id (rich docs)
  markdown            text,        -- parse output for grounding
  structured          jsonb,       -- exact cells for spreadsheets (tabular.ts)
  error               text,
  created_at          timestamptz not null default now()
);

create index pulse_update_files_update_idx on public.pulse_update_files (update_id);
create index pulse_update_files_fp_idx on public.pulse_update_files (content_fingerprint);
create index pulse_update_files_parse_idx on public.pulse_update_files (parse_status);

alter table public.pulse_update_files enable row level security;

create policy pulse_update_files_select on public.pulse_update_files
  for select to authenticated
  using ( (select private.pulse_update_in_scope(update_id)) );

-- ---------- pulse_observations -------------------------------
-- Cell-shaped extraction results, append-only. The review queue is
-- `needs_review and reviewed_at is null`. Nothing here is a ledger value
-- until confirmed (by a partner, or by the strict auto-entry policy).
create table public.pulse_observations (
  id               uuid primary key default gen_random_uuid(),
  update_id        uuid not null references public.pulse_updates (id) on delete cascade,
  pulse_company_id uuid not null references public.pulse_companies (id) on delete cascade,
  user_id          uuid references public.profiles (id) on delete cascade,
  fund_id          uuid references public.funds (id)    on delete cascade,
  metric_key       text not null,
  value            numeric,
  unit             text check (unit in ('usd', 'pct', 'count', 'months')),
  period_start     date,
  period_end       date,
  grain            text check (grain in ('monthly', 'quarterly', 'annual')),
  period_status    text not null default 'missing'
                     check (period_status in ('explicit', 'inferred', 'missing')),
  as_of            date,
  status           text not null default 'found'
                     check (status in ('found', 'inferred', 'missing', 'confirmed', 'rejected')),
  confidence       numeric,
  evidence         text,           -- verbatim quote, substring-grounded in code
  source_ref       text,           -- attributed hop email or filename
  votes            jsonb not null default '[]'::jsonb,
  needs_review     boolean not null default true,
  review_reason    text,
  reviewed_by      uuid references public.profiles (id) on delete set null,
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint pulse_observations_one_scope check (num_nonnulls(user_id, fund_id) = 1),
  constraint pulse_observations_update_metric_uniq unique (update_id, metric_key)
);

create index pulse_observations_company_metric_idx
  on public.pulse_observations (pulse_company_id, metric_key);
create index pulse_observations_review_idx
  on public.pulse_observations (pulse_company_id)
  where needs_review and reviewed_at is null;
create index pulse_observations_user_idx on public.pulse_observations (user_id) where user_id is not null;
create index pulse_observations_fund_idx on public.pulse_observations (fund_id) where fund_id is not null;

alter table public.pulse_observations enable row level security;

create trigger pulse_observations_set_updated_at
  before update on public.pulse_observations
  for each row execute function public.set_updated_at();

create policy pulse_observations_select on public.pulse_observations
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );

-- ---------- pulse_ledger -------------------------------------
-- The confirmed time series, append-only. Corrections append a superseding
-- entry (supersedes_entry_id); nothing updates in place, so "what we knew
-- when" is a filter on entered_at. The live-row invariant (one un-superseded
-- entry per company+metric+as_of) is enforced by the confirm action.
create table public.pulse_ledger (
  id                  uuid primary key default gen_random_uuid(),
  pulse_company_id    uuid not null references public.pulse_companies (id) on delete cascade,
  metric_key          text not null,
  as_of               date not null,
  value               numeric not null,
  unit                text not null check (unit in ('usd', 'pct', 'count', 'months')),
  observation_id      uuid references public.pulse_observations (id) on delete set null,
  entered_by          text not null,    -- 'auto' or the confirming user id
  supersedes_entry_id uuid references public.pulse_ledger (id) on delete set null,
  entered_at          timestamptz not null default now()
);

create index pulse_ledger_series_idx
  on public.pulse_ledger (pulse_company_id, metric_key, as_of);

alter table public.pulse_ledger enable row level security;

create policy pulse_ledger_select on public.pulse_ledger
  for select to authenticated
  using ( (select private.pulse_company_in_scope(pulse_company_id)) );

-- ---------- pulse_company_state ------------------------------
-- The deterministic E2B computation cache: latest/deltas/run rates/runway in
-- `computed`, plus brief_audit_ref (display-rounded values the numeral audit
-- checks generated prose against). ledger_fingerprint makes recompute a
-- content-addressed no-op.
create table public.pulse_company_state (
  pulse_company_id   uuid primary key references public.pulse_companies (id) on delete cascade,
  computed           jsonb,
  brief_audit_ref    jsonb,
  ledger_fingerprint text,
  computed_at        timestamptz,
  updated_at         timestamptz not null default now()
);

alter table public.pulse_company_state enable row level security;

create trigger pulse_company_state_set_updated_at
  before update on public.pulse_company_state
  for each row execute function public.set_updated_at();

create policy pulse_company_state_select on public.pulse_company_state
  for select to authenticated
  using ( (select private.pulse_company_in_scope(pulse_company_id)) );

-- ---------- pulse_flags --------------------------------------
-- Pure-code rule engine output. Observation-phrased, never advice; severity
-- comes from code thresholds (PULSE_RULES_VERSION), never from a model.
create table public.pulse_flags (
  id               uuid primary key default gen_random_uuid(),
  pulse_company_id uuid not null references public.pulse_companies (id) on delete cascade,
  rule_key         text not null
                     check (rule_key in ('runway_low', 'burn_spike', 'headcount_drop',
                                         'revenue_drop', 'missed_cycles', 'contradiction',
                                         'review_backlog')),
  severity         text not null check (severity in ('watch', 'warn', 'critical')),
  status           text not null default 'open'
                     check (status in ('open', 'acknowledged', 'resolved')),
  details          jsonb not null default '{}'::jsonb,  -- inputs, threshold, computed, web evidence cards
  fingerprint      text not null,                        -- dedupes re-fires while open
  rules_version    text,
  fired_at         timestamptz not null default now(),
  resolved_at      timestamptz,
  updated_at       timestamptz not null default now()
);

create unique index pulse_flags_open_uniq
  on public.pulse_flags (pulse_company_id, fingerprint) where status = 'open';
create index pulse_flags_company_idx on public.pulse_flags (pulse_company_id, status);

alter table public.pulse_flags enable row level security;

create trigger pulse_flags_set_updated_at
  before update on public.pulse_flags
  for each row execute function public.set_updated_at();

create policy pulse_flags_select on public.pulse_flags
  for select to authenticated
  using ( (select private.pulse_company_in_scope(pulse_company_id)) );

-- ---------- pulse_company_wiki -------------------------------
-- The clarity_company_wiki pattern: one maintained markdown artifact per
-- company, rebuilt from confirmed cells + the ledger index (never raw
-- founder text).
create table public.pulse_company_wiki (
  pulse_company_id uuid primary key references public.pulse_companies (id) on delete cascade,
  markdown   text,
  summary    text,
  status     text not null default 'building'
               check (status in ('building', 'ready', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.pulse_company_wiki enable row level security;

create trigger pulse_company_wiki_set_updated_at
  before update on public.pulse_company_wiki
  for each row execute function public.set_updated_at();

create policy pulse_company_wiki_select on public.pulse_company_wiki
  for select to authenticated
  using ( (select private.pulse_company_in_scope(pulse_company_id)) );

-- ---------- pulse_briefs + pulse_brief_pages -----------------
-- One brief per scope per ISO Monday; the unique index is the cron tick's
-- idempotency guarantee. heat_list is pure code (ordered by runway, never a
-- quality ranking). Pages are per-company, fence-claimed, citation- and
-- numeral-audited, with a deterministic template fallback.
create table public.pulse_briefs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references public.profiles (id) on delete cascade,
  fund_id     uuid references public.funds (id)    on delete cascade,
  week_of     date not null,    -- the ISO Monday
  status      text not null default 'queued'
                check (status in ('queued', 'running', 'ready', 'failed')),
  heat_list   jsonb not null default '[]'::jsonb,
  error       text,
  started_at  timestamptz,      -- atomic-claim fence
  finished_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint pulse_briefs_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

create unique index pulse_briefs_user_week_uniq
  on public.pulse_briefs (user_id, week_of) where user_id is not null;
create unique index pulse_briefs_fund_week_uniq
  on public.pulse_briefs (fund_id, week_of) where fund_id is not null;
create index pulse_briefs_status_idx on public.pulse_briefs (status);

alter table public.pulse_briefs enable row level security;

create trigger pulse_briefs_set_updated_at
  before update on public.pulse_briefs
  for each row execute function public.set_updated_at();

create policy pulse_briefs_select on public.pulse_briefs
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );

create table public.pulse_brief_pages (
  id               uuid primary key default gen_random_uuid(),
  brief_id         uuid not null references public.pulse_briefs (id) on delete cascade,
  pulse_company_id uuid not null references public.pulse_companies (id) on delete cascade,
  status           text not null default 'queued'
                     check (status in ('queued', 'running', 'ready', 'fallback', 'failed')),
  markdown         text,
  citation_audit   jsonb,    -- {quotesChecked, numeralsChecked, repairs}
  model            text,
  error            text,
  started_at       timestamptz,  -- atomic-claim fence
  finished_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint pulse_brief_pages_uniq unique (brief_id, pulse_company_id)
);

create index pulse_brief_pages_brief_idx on public.pulse_brief_pages (brief_id);

alter table public.pulse_brief_pages enable row level security;

create trigger pulse_brief_pages_set_updated_at
  before update on public.pulse_brief_pages
  for each row execute function public.set_updated_at();

create policy pulse_brief_pages_select on public.pulse_brief_pages
  for select to authenticated
  using ( (select private.pulse_company_in_scope(pulse_company_id)) );

-- ---------- pulse_chase_drafts -------------------------------
-- Copy-only nudges for silent founders. No send code exists anywhere in v1;
-- is_sent_draft/sent_at exist so a future explicit send feature would be an
-- auditable schema change, not a silent behavior change.
create table public.pulse_chase_drafts (
  id               uuid primary key default gen_random_uuid(),
  pulse_company_id uuid not null references public.pulse_companies (id) on delete cascade,
  subject          text not null,
  body             text not null,
  basis            jsonb not null default '{}'::jsonb,  -- {cadence, dueDays, rightsSource}
  is_sent_draft    boolean not null default true,
  sent_at          timestamptz,                          -- always null in v1
  created_at       timestamptz not null default now()
);

create index pulse_chase_drafts_company_idx
  on public.pulse_chase_drafts (pulse_company_id, created_at desc);

alter table public.pulse_chase_drafts enable row level security;

create policy pulse_chase_drafts_select on public.pulse_chase_drafts
  for select to authenticated
  using ( (select private.pulse_company_in_scope(pulse_company_id)) );

-- ---------- storage bucket ----------------------------------
-- Private bucket for manual/backfill upload files; service role uploads,
-- signed URLs download (the inbound-attachments doctrine).
insert into storage.buckets (id, name, public)
values ('pulse-updates', 'pulse-updates', false)
on conflict (id) do nothing;
