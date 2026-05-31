-- =============================================================
-- 0005 RLS policies
-- Every cross-table membership check is funneled through a private.* definer
-- helper, so no policy ever queries the table it protects -> no recursion.
-- auth.uid() and helpers are wrapped in (select ...) so the planner runs them
-- once per statement (initPlan) instead of once per row.
-- =============================================================

-- ---------- profiles ----------------------------------------
create policy profiles_select_self on public.profiles
  for select to authenticated
  using ( id = (select auth.uid()) );

create policy profiles_select_co_members on public.profiles
  for select to authenticated
  using ( (select private.shares_fund_with(id)) );

create policy profiles_update_self on public.profiles
  for update to authenticated
  using ( id = (select auth.uid()) )
  with check ( id = (select auth.uid()) );
-- No INSERT/DELETE policy: profiles are created by handle_new_user() and
-- removed only via the auth.users cascade.

-- ---------- funds -------------------------------------------
create policy funds_select_members on public.funds
  for select to authenticated
  using ( id in (select private.user_fund_ids()) );

create policy funds_update_admin on public.funds
  for update to authenticated
  using ( (select private.is_fund_member(id, 'admin')) )
  with check ( (select private.is_fund_member(id, 'admin')) );

create policy funds_delete_admin on public.funds
  for delete to authenticated
  using ( (select private.is_fund_member(id, 'admin')) );
-- No INSERT policy: funds are created only via the create_fund() RPC, which
-- atomically inserts the creator's admin membership.

-- ---------- fund_members ------------------------------------
create policy fund_members_select on public.fund_members
  for select to authenticated
  using ( fund_id in (select private.user_fund_ids()) );

create policy fund_members_insert_admin on public.fund_members
  for insert to authenticated
  with check ( (select private.is_fund_member(fund_id, 'admin')) );

create policy fund_members_update_admin on public.fund_members
  for update to authenticated
  using ( (select private.is_fund_member(fund_id, 'admin')) )
  with check ( (select private.is_fund_member(fund_id, 'admin')) );

-- Admins remove anyone; a member may remove themselves (leave). The
-- guard_last_admin trigger backstops both against orphaning the fund.
create policy fund_members_delete on public.fund_members
  for delete to authenticated
  using (
    (select private.is_fund_member(fund_id, 'admin'))
    or user_id = (select auth.uid())
  );

-- ---------- fund_invitations --------------------------------
create policy fund_invitations_select_admin on public.fund_invitations
  for select to authenticated
  using ( (select private.is_fund_member(fund_id, 'admin')) );

create policy fund_invitations_insert_admin on public.fund_invitations
  for insert to authenticated
  with check (
    (select private.is_fund_member(fund_id, 'admin'))
    and invited_by = (select auth.uid())
  );

-- Revoke is an UPDATE to status='revoked'; rows persist for audit and are
-- cascade-cleaned only when the fund is deleted.
create policy fund_invitations_update_admin on public.fund_invitations
  for update to authenticated
  using ( (select private.is_fund_member(fund_id, 'admin')) )
  with check ( (select private.is_fund_member(fund_id, 'admin')) );
