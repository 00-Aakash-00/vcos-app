-- =============================================================
-- 0007 theses
-- One investment thesis per scope: either a user (personal space) or a fund.
-- num_nonnulls() enforces exactly one scope; partial unique indexes enforce one
-- row per user and one per fund. Structured fields live in JSONB so the survey
-- absorbs the full spectrum of fund types (mega-fund to angel/SPV) and stays
-- extensible without migrations; raw_thesis, status, and the extraction
-- provenance stay first-class columns.
-- Authorization mirrors funds: personal rows are owner-only; fund rows are
-- readable by every member and writable by admins, via the private.* helpers
-- (so no policy queries the table it protects -> no recursion).
-- =============================================================

create table public.theses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references public.profiles (id) on delete cascade,  -- set => personal
  fund_id     uuid references public.funds (id)    on delete cascade,  -- set => fund
  raw_thesis  text  not null default '',                 -- the pasted thesis (survey part 1)
  fields      jsonb not null default '{}'::jsonb,         -- confirmed structured values (ThesisFields)
  extraction  jsonb,                                      -- provenance: { model, uncertainFields, extractedAt }
  status      text  not null default 'draft'
              check (status in ('draft', 'completed', 'skipped')),
  updated_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint theses_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

-- One thesis per user (personal) and one per fund. Partial so the NULL scope
-- column never collides (a fund row has NULL user_id, and vice versa).
create unique index theses_user_uniq on public.theses (user_id) where user_id is not null;
create unique index theses_fund_uniq on public.theses (fund_id) where fund_id is not null;

alter table public.theses enable row level security;

create trigger theses_set_updated_at
  before update on public.theses
  for each row execute function public.set_updated_at();

-- ---------- RLS ---------------------------------------------
-- Read: your own personal thesis, or the thesis of any fund you belong to.
create policy theses_select on public.theses
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );

-- Insert personal: only your own row, with no fund scope.
create policy theses_insert_personal on public.theses
  for insert to authenticated
  with check ( user_id = (select auth.uid()) and fund_id is null );

-- Insert fund: only fund admins, with no user scope.
create policy theses_insert_fund on public.theses
  for insert to authenticated
  with check (
    fund_id is not null
    and user_id is null
    and (select private.is_fund_member(fund_id, 'admin'))
  );

-- Update personal: the owner only.
create policy theses_update_personal on public.theses
  for update to authenticated
  using ( user_id = (select auth.uid()) )
  with check ( user_id = (select auth.uid()) );

-- Update fund: admins only.
create policy theses_update_fund on public.theses
  for update to authenticated
  using ( fund_id is not null and (select private.is_fund_member(fund_id, 'admin')) )
  with check ( fund_id is not null and (select private.is_fund_member(fund_id, 'admin')) );
-- No DELETE policy: an abandoned thesis is the 'skipped' status; rows are
-- removed only via the user/fund cascade.
