-- =============================================================
-- 0024 Quarter Close — the LP quarter, closed
-- The LPA becomes a partner-confirmed Fund Terms Register (every entry
-- pinned to a verbatim quote, NOTHING auto-confirms); fund math (fees,
-- carry accrual, capital-account roll-forwards, XIRR, TVPI/DPI/RVPI) is
-- computed in E2B from confirmed rows only; the admin's statement is
-- machine-read, partner-checked, and reconciled in pure code (named
-- discrepancies, never silent adjustment); tear sheets cite Pulse's
-- confirmed ledger; the letter is drafted, audited, and exported .docx.
-- AI assists, the VC decides.
--
-- Conventions from 20260612120000_pulse.sql / 20260610120000_terms_studio.sql:
-- text+CHECK statuses, jsonb for AI fields, denormalized scope pair with
-- num_nonnulls()=1 on the parent, private.*_in_scope() SECURITY DEFINER
-- child checks, set_updated_at triggers, ENABLE (never FORCE) RLS, clients
-- SELECT only — every write goes through the service role inside
-- scope-checked server actions / workers.
--
-- Tables: qc_funds, qc_documents, qc_lps, qc_lp_flows, qc_positions,
--         qc_position_events, qc_marks, qc_terms, qc_statement_lines,
--         qc_runs, qc_run_steps, qc_discrepancies, qc_tear_sheets,
--         qc_letters.
-- Alters: generated_documents.kind += 'lp_letter', 'quarter_pack'.
-- =============================================================

-- ---------- qc_funds ------------------------------------------
-- The LEGAL fund vehicle. public.funds is the multi-tenant organization
-- (members, roles); one scope may run several vehicles (Fund I, Fund II),
-- so the vehicle is its own row hanging off the scope pair.
create table public.qc_funds (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid references public.profiles (id) on delete cascade,
  fund_id               uuid references public.funds (id)    on delete cascade,
  name                  text not null,
  vintage_year          int,
  first_close_date      date not null,
  final_close_date      date,
  investment_period_end date,            -- denormalized from the confirmed register for math convenience
  currency              text not null default 'USD' check (currency = 'USD'),  -- v1 fence
  gp_entity_name        text,
  admin_name            text,            -- the fund administrator (letter boilerplate, reconciliation copy)
  style_notes           jsonb not null default '{}'::jsonb,  -- digit-free tone descriptors, code-linted
  status                text not null default 'active'
                          check (status in ('active', 'wound_down')),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint qc_funds_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

create index qc_funds_user_idx on public.qc_funds (user_id) where user_id is not null;
create index qc_funds_fund_idx on public.qc_funds (fund_id) where fund_id is not null;

alter table public.qc_funds enable row level security;

create trigger qc_funds_set_updated_at
  before update on public.qc_funds
  for each row execute function public.set_updated_at();

create policy qc_funds_select on public.qc_funds
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );
-- No client write policy: service-role writes via scope-checked actions.

-- "Is this vehicle visible to the current user?" — the parent-scope check
-- for every child table that carries qc_fund_id.
create or replace function private.qc_fund_in_scope(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.qc_funds f
    where f.id = p_id
      and ( f.user_id = (select auth.uid()) or f.fund_id in (select private.user_fund_ids()) )
  );
$$;

revoke all     on function private.qc_fund_in_scope(uuid) from public;
grant  execute on function private.qc_fund_in_scope(uuid) to authenticated;

-- ---------- qc_lps --------------------------------------------
-- The LP roster. Fee overrides and carry exemptions are NOT stored here:
-- they resolve at math-input assembly from confirmed lp-scoped register
-- rows (side letters) and from kind = 'gp_commit' (no fee, no carry).
create table public.qc_lps (
  id              uuid primary key default gen_random_uuid(),
  qc_fund_id      uuid not null references public.qc_funds (id) on delete cascade,
  name            text not null,
  kind            text not null default 'institution'
                    check (kind in ('individual', 'institution', 'fund_of_funds', 'gp_commit')),
  email           text,
  committed_usd   numeric(18,2) not null check (committed_usd > 0),
  commitment_date date,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index qc_lps_fund_idx on public.qc_lps (qc_fund_id);

alter table public.qc_lps enable row level security;

create trigger qc_lps_set_updated_at
  before update on public.qc_lps
  for each row execute function public.set_updated_at();

create policy qc_lps_select on public.qc_lps
  for select to authenticated
  using ( (select private.qc_fund_in_scope(qc_fund_id)) );

create or replace function private.qc_lp_in_scope(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.qc_lps l
    where l.id = p_id and (select private.qc_fund_in_scope(l.qc_fund_id))
  );
$$;

revoke all     on function private.qc_lp_in_scope(uuid) from public;
grant  execute on function private.qc_lp_in_scope(uuid) to authenticated;

-- ---------- qc_documents --------------------------------------
-- LPA, side letters, admin statements, prior letters. Side letters are
-- partner-attributed to an LP at upload (deterministic, never a classifier).
-- content_fingerprint: re-uploading the same file mints nothing.
create table public.qc_documents (
  id                  uuid primary key default gen_random_uuid(),
  qc_fund_id          uuid not null references public.qc_funds (id) on delete cascade,
  lp_id               uuid references public.qc_lps (id) on delete set null,
  kind                text not null
                        check (kind in ('lpa', 'side_letter', 'admin_statement', 'prior_letter')),
  period_end          date,            -- admin statements / prior letters
  filename            text,
  content_type        text,
  content_length      bigint,
  storage_path        text,            -- file in the quarter-docs bucket
  content_fingerprint text not null,
  parse_status        text not null default 'queued'
                        check (parse_status in ('queued', 'parsing', 'parsed', 'failed')),
  parse_job_id        text,            -- LlamaParse job id
  markdown            text,            -- parse output for grounding
  error               text,
  uploaded_by         uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create unique index qc_documents_fund_fp_uniq
  on public.qc_documents (qc_fund_id, content_fingerprint);
create index qc_documents_fund_idx  on public.qc_documents (qc_fund_id, kind);
create index qc_documents_parse_idx on public.qc_documents (parse_status);

alter table public.qc_documents enable row level security;

create trigger qc_documents_set_updated_at
  before update on public.qc_documents
  for each row execute function public.set_updated_at();

create policy qc_documents_select on public.qc_documents
  for select to authenticated
  using ( (select private.qc_fund_in_scope(qc_fund_id)) );

create or replace function private.qc_document_in_scope(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.qc_documents d
    where d.id = p_id and (select private.qc_fund_in_scope(d.qc_fund_id))
  );
$$;

revoke all     on function private.qc_document_in_scope(uuid) from public;
grant  execute on function private.qc_document_in_scope(uuid) to authenticated;

-- ---------- qc_lp_flows ---------------------------------------
-- Append-only cash-flow record per LP. content_fingerprint makes bulk
-- re-import a no-op (the pulse_updates dedupe doctrine).
create table public.qc_lp_flows (
  id                  uuid primary key default gen_random_uuid(),
  lp_id               uuid not null references public.qc_lps (id) on delete cascade,
  kind                text not null
                        check (kind in ('call', 'distribution', 'recallable_distribution')),
  amount_usd          numeric(18,2) not null check (amount_usd > 0),
  flow_date           date not null,
  call_number         int,
  memo                text,
  source              text not null default 'entered'
                        check (source in ('entered', 'imported')),
  content_fingerprint text,
  created_by          uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now()
);

create unique index qc_lp_flows_fp_uniq
  on public.qc_lp_flows (lp_id, content_fingerprint) where content_fingerprint is not null;
create index qc_lp_flows_lp_idx on public.qc_lp_flows (lp_id, flow_date);

alter table public.qc_lp_flows enable row level security;

create policy qc_lp_flows_select on public.qc_lp_flows
  for select to authenticated
  using ( (select private.qc_lp_in_scope(lp_id)) );

-- ---------- qc_positions --------------------------------------
-- The deal-identity seam: manual partner-confirmed links to pulse_companies
-- (and through it company_profiles). Never a classifier. Unlinked positions
-- get the deterministic economics-only tear sheet.
create table public.qc_positions (
  id                 uuid primary key default gen_random_uuid(),
  qc_fund_id         uuid not null references public.qc_funds (id) on delete cascade,
  name               text not null,
  security           text,            -- "Series A Preferred"
  pulse_company_id   uuid references public.pulse_companies (id)  on delete set null,
  company_profile_id uuid references public.company_profiles (id) on delete set null,
  status             text not null default 'active'
                       check (status in ('active', 'exited', 'written_off')),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create unique index qc_positions_pulse_uniq
  on public.qc_positions (qc_fund_id, pulse_company_id) where pulse_company_id is not null;
create index qc_positions_fund_idx on public.qc_positions (qc_fund_id, status);

alter table public.qc_positions enable row level security;

create trigger qc_positions_set_updated_at
  before update on public.qc_positions
  for each row execute function public.set_updated_at();

create policy qc_positions_select on public.qc_positions
  for select to authenticated
  using ( (select private.qc_fund_in_scope(qc_fund_id)) );

create or replace function private.qc_position_in_scope(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.qc_positions p
    where p.id = p_id and (select private.qc_fund_in_scope(p.qc_fund_id))
  );
$$;

revoke all     on function private.qc_position_in_scope(uuid) from public;
grant  execute on function private.qc_position_in_scope(uuid) to authenticated;

-- ---------- qc_position_events --------------------------------
-- Append-only cost basis. proceeds events carry cost_relieved_usd so
-- realized P&L is explicit data, never an allocation guess.
create table public.qc_position_events (
  id                uuid primary key default gen_random_uuid(),
  position_id       uuid not null references public.qc_positions (id) on delete cascade,
  kind              text not null
                      check (kind in ('investment', 'follow_on', 'proceeds', 'write_off')),
  amount_usd        numeric(18,2) not null check (amount_usd >= 0),
  cost_relieved_usd numeric(18,2) check (cost_relieved_usd >= 0),
  event_date        date not null,
  memo              text,
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now()
);

create index qc_position_events_position_idx
  on public.qc_position_events (position_id, event_date);

alter table public.qc_position_events enable row level security;

create policy qc_position_events_select on public.qc_position_events
  for select to authenticated
  using ( (select private.qc_position_in_scope(position_id)) );

-- ---------- qc_marks ------------------------------------------
-- Partner-entered, NEVER proposed. entered_by is NOT NULL: no service path
-- mints a mark without a human. Restatements append a superseding row
-- (the pulse_ledger chain); the live row per (position, period) is the
-- un-superseded one. carried_forward records the explicit hold action.
create table public.qc_marks (
  id                 uuid primary key default gen_random_uuid(),
  position_id        uuid not null references public.qc_positions (id) on delete cascade,
  period_end         date not null,
  value_usd          numeric(18,2) not null check (value_usd >= 0),
  basis              text,           -- the partner's stated method ("last round price")
  note               text,
  carried_forward    boolean not null default false,
  entered_by         uuid not null references public.profiles (id) on delete restrict,
  superseded         boolean not null default false,
  supersedes_mark_id uuid references public.qc_marks (id) on delete set null,
  created_at         timestamptz not null default now()
);

create unique index qc_marks_live_uniq
  on public.qc_marks (position_id, period_end) where not superseded;
create index qc_marks_position_idx on public.qc_marks (position_id, period_end);

alter table public.qc_marks enable row level security;

create policy qc_marks_select on public.qc_marks
  for select to authenticated
  using ( (select private.qc_position_in_scope(position_id)) );

-- ---------- qc_terms ------------------------------------------
-- The Fund Terms Register. Cell-shaped extraction (terms convention),
-- deterministic severity from lpa-norms, and NOTHING auto-confirms:
-- applyRegisterPolicy pins autoEnter false; every row waits for a partner.
-- lp_id non-null = a side-letter override scoped to that LP.
-- The fund math reads CONFIRMED rows only.
create table public.qc_terms (
  id                 uuid primary key default gen_random_uuid(),
  qc_fund_id         uuid not null references public.qc_funds (id) on delete cascade,
  lp_id              uuid references public.qc_lps (id) on delete cascade,
  term_key           text not null
                       check (term_key in (
                         'management_fee_rate', 'management_fee_step_down', 'fee_offset',
                         'organizational_expense_cap', 'carried_interest_rate',
                         'preferred_return_hurdle', 'waterfall_type', 'gp_catch_up',
                         'clawback', 'gp_commitment', 'recycling', 'investment_period',
                         'fund_term', 'successor_fund_restriction', 'key_man_provision',
                         'no_fault_divorce', 'lpac', 'indemnification_standard',
                         'reporting_obligations', 'valuation_policy', 'mfn_clause',
                         'side_letter_fee_break', 'excuse_rights', 'co_investment_rights'
                       )),
  source_document_id uuid references public.qc_documents (id) on delete set null,
  cell               jsonb not null,   -- {value, status, confidence, evidence, sourceRef}
  normalized         jsonb,            -- lpa-norms typed value
  severity           text not null default 'info'
                       check (severity in ('ok', 'info', 'caution', 'red_flag')),
  vote_count         int,
  pass_count         int,
  needs_review       boolean not null default true,
  review_reason      text,
  status             text not null default 'proposed'
                       check (status in ('proposed', 'confirmed', 'rejected')),
  confirmed_by       uuid references public.profiles (id) on delete set null,
  confirmed_at       timestamptz,
  norms_version      text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create unique index qc_terms_key_uniq
  on public.qc_terms (qc_fund_id, term_key, lp_id) nulls not distinct;
create index qc_terms_fund_idx on public.qc_terms (qc_fund_id, status);
create index qc_terms_review_idx
  on public.qc_terms (qc_fund_id) where status = 'proposed';

alter table public.qc_terms enable row level security;

create trigger qc_terms_set_updated_at
  before update on public.qc_terms
  for each row execute function public.set_updated_at();

create policy qc_terms_select on public.qc_terms
  for select to authenticated
  using ( (select private.qc_fund_in_scope(qc_fund_id)) );

-- ---------- qc_statement_lines --------------------------------
-- Machine-read admin capital-account statement, line-scoped grounding.
-- Grounded + digit-matched lines enter reconciliation; ungrounded or
-- ambiguous lines queue for partner confirmation and are EXCLUDED from
-- the tie-out until confirmed.
create table public.qc_statement_lines (
  id           uuid primary key default gen_random_uuid(),
  document_id  uuid not null references public.qc_documents (id) on delete cascade,
  lp_id        uuid references public.qc_lps (id) on delete set null,
  lp_name_raw  text,            -- the statement's own LP label (deterministic match input)
  period_end   date not null,
  field        text not null
                 check (field in ('beginning_balance', 'contributions', 'distributions',
                                  'management_fees', 'allocated_gain_loss', 'carry',
                                  'ending_balance', 'unfunded_commitment', 'other')),
  label_raw    text,            -- the statement's own field label (for 'other' lines)
  value_usd    numeric(18,2) not null,
  evidence     text,            -- the verbatim statement line
  grounded     boolean not null default false,
  needs_review boolean not null default false,
  reviewed_by  uuid references public.profiles (id) on delete set null,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now()
);

create unique index qc_statement_lines_uniq
  on public.qc_statement_lines (document_id, lp_id, field, label_raw) nulls not distinct;
create index qc_statement_lines_doc_idx on public.qc_statement_lines (document_id);

alter table public.qc_statement_lines enable row level security;

create policy qc_statement_lines_select on public.qc_statement_lines
  for select to authenticated
  using ( (select private.qc_document_in_scope(document_id)) );

-- ---------- qc_runs / qc_run_steps ----------------------------
-- The ts_runs state machine plus attempt caps and an inputs fingerprint:
-- a succeeded assemble over identical inputs short-circuits; runs are
-- append-only and the latest succeeded run per (fund, period) is the pack.
create table public.qc_runs (
  id                 uuid primary key default gen_random_uuid(),
  qc_fund_id         uuid not null references public.qc_funds (id) on delete cascade,
  kind               text not null check (kind in ('register', 'statement', 'assemble')),
  period_end         date,            -- assemble runs
  document_id        uuid references public.qc_documents (id) on delete cascade,  -- register/statement runs
  status             text not null default 'queued'
                       check (status in ('queued', 'running', 'succeeded', 'failed', 'canceled')),
  config             jsonb not null default '{}'::jsonb,
  report             jsonb,           -- math output + audit refs for assemble runs
  inputs_fingerprint text,
  attempt_count      int not null default 0,
  model              text,
  error              text,
  created_by         uuid references public.profiles (id) on delete set null,
  started_at         timestamptz,     -- atomic-claim fence
  finished_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index qc_runs_fund_idx   on public.qc_runs (qc_fund_id, kind);
create index qc_runs_status_idx on public.qc_runs (status);
-- At most one active run per (fund, kind, period, document) — idempotency
-- for the kick; nulls-not-distinct folds the per-document and per-period
-- variants into one rule.
create unique index qc_runs_active_uniq
  on public.qc_runs (qc_fund_id, kind, period_end, document_id)
  nulls not distinct
  where status in ('queued', 'running');

alter table public.qc_runs enable row level security;

create trigger qc_runs_set_updated_at
  before update on public.qc_runs
  for each row execute function public.set_updated_at();

create policy qc_runs_select on public.qc_runs
  for select to authenticated
  using ( (select private.qc_fund_in_scope(qc_fund_id)) );

create or replace function private.qc_run_in_scope(p_run_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.qc_runs r
    where r.id = p_run_id and (select private.qc_fund_in_scope(r.qc_fund_id))
  );
$$;

revoke all     on function private.qc_run_in_scope(uuid) from public;
grant  execute on function private.qc_run_in_scope(uuid) to authenticated;

create table public.qc_run_steps (
  id          uuid primary key default gen_random_uuid(),
  run_id      uuid not null references public.qc_runs (id) on delete cascade,
  step        text not null,
  status      text not null default 'queued'
                check (status in ('queued', 'running', 'succeeded', 'failed')),
  title       text,
  summary     text,
  findings    jsonb not null default '{}'::jsonb,
  tokens      int,
  error       text,
  started_at  timestamptz,
  finished_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint qc_run_steps_uniq unique (run_id, step)
);

create index qc_run_steps_run_idx on public.qc_run_steps (run_id);

alter table public.qc_run_steps enable row level security;

create trigger qc_run_steps_set_updated_at
  before update on public.qc_run_steps
  for each row execute function public.set_updated_at();

create policy qc_run_steps_select on public.qc_run_steps
  for select to authenticated
  using ( (select private.qc_run_in_scope(run_id)) );

-- ---------- qc_discrepancies ----------------------------------
-- Pure-code reconciliation output. Never auto-adjusted; never blocks
-- assembly or export; resolution is a partner action with a note.
create table public.qc_discrepancies (
  id              uuid primary key default gen_random_uuid(),
  run_id          uuid not null references public.qc_runs (id) on delete cascade,
  lp_id           uuid references public.qc_lps (id) on delete set null,
  code            text not null
                    check (code in ('ending_balance_mismatch', 'contributions_mismatch',
                                    'distributions_mismatch', 'fee_mismatch',
                                    'gain_loss_mismatch', 'unfunded_mismatch',
                                    'lp_missing_from_statement', 'lp_unmatched_statement_line',
                                    'statement_line_ungrounded', 'equalization_interest_not_modeled',
                                    'fee_offset_not_modeled', 'marks_total_vs_nav')),
  computed_usd    numeric(18,2),
  statement_usd   numeric(18,2),
  delta_usd       numeric(18,2),
  detail          text,            -- the deterministic trace sentence inputs
  status          text not null default 'open'
                    check (status in ('open', 'acknowledged', 'resolved')),
  resolution_note text,
  resolved_by     uuid references public.profiles (id) on delete set null,
  resolved_at     timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index qc_discrepancies_run_idx on public.qc_discrepancies (run_id, status);

alter table public.qc_discrepancies enable row level security;

create trigger qc_discrepancies_set_updated_at
  before update on public.qc_discrepancies
  for each row execute function public.set_updated_at();

create policy qc_discrepancies_select on public.qc_discrepancies
  for select to authenticated
  using ( (select private.qc_run_in_scope(run_id)) );

-- ---------- qc_tear_sheets ------------------------------------
-- One per (assemble run, position). Fence-claimed like pulse_brief_pages;
-- prose is citation- and numeral-audited with a deterministic fallback.
create table public.qc_tear_sheets (
  id             uuid primary key default gen_random_uuid(),
  run_id         uuid not null references public.qc_runs (id) on delete cascade,
  position_id    uuid not null references public.qc_positions (id) on delete cascade,
  status         text not null default 'queued'
                   check (status in ('queued', 'running', 'ready', 'fallback', 'failed')),
  findings       jsonb,           -- the condensed evidence block (ids + quotes)
  prose_markdown text,
  citation_audit jsonb,
  numeral_audit  jsonb,
  used_template  boolean not null default false,
  model          text,
  error          text,
  started_at     timestamptz,     -- atomic-claim fence
  finished_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint qc_tear_sheets_uniq unique (run_id, position_id)
);

create index qc_tear_sheets_run_idx on public.qc_tear_sheets (run_id);

alter table public.qc_tear_sheets enable row level security;

create trigger qc_tear_sheets_set_updated_at
  before update on public.qc_tear_sheets
  for each row execute function public.set_updated_at();

create policy qc_tear_sheets_select on public.qc_tear_sheets
  for select to authenticated
  using ( (select private.qc_run_in_scope(run_id)) );

-- ---------- qc_letters ----------------------------------------
-- One letter per assemble run. Copy-only until exported; NO send columns:
-- the chase-drafts doctrine — adding a send path later must be an auditable
-- schema change, never a silent behavior change.
create table public.qc_letters (
  id                    uuid primary key default gen_random_uuid(),
  run_id                uuid not null references public.qc_runs (id) on delete cascade,
  status                text not null default 'drafted'
                          check (status in ('drafted', 'edited', 'exported')),
  draft_markdown        text,
  edited_markdown       text,            -- partner edits in place
  skeptic               jsonb,           -- challenges raised + the one constrained repair
  citation_audit        jsonb,
  numeral_audit         jsonb,
  used_template         boolean not null default false,
  generated_document_id uuid references public.generated_documents (id) on delete set null,
  exported_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint qc_letters_run_uniq unique (run_id)
);

alter table public.qc_letters enable row level security;

create trigger qc_letters_set_updated_at
  before update on public.qc_letters
  for each row execute function public.set_updated_at();

create policy qc_letters_select on public.qc_letters
  for select to authenticated
  using ( (select private.qc_run_in_scope(run_id)) );

-- ---------- generated_documents: new kinds --------------------
alter table public.generated_documents
  drop constraint generated_documents_kind_check;
alter table public.generated_documents
  add constraint generated_documents_kind_check
  check (kind in ('memo', 'mou', 'loi', 'valuation_model', 'term_sheet',
                  'lp_letter', 'quarter_pack', 'other'));
