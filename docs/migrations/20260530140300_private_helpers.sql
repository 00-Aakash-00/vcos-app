-- =============================================================
-- 0004 private SECURITY DEFINER helpers (anti-recursion core)
-- These run as the function OWNER and therefore BYPASS RLS on the tables they
-- read. Referencing fund_members from inside a fund_members policy via one of
-- these helpers does NOT re-trigger that policy -> no infinite recursion. This
-- is the canonical Supabase pattern. Helpers live in the `private` schema,
-- which is NOT in config.toml's exposed `schemas`, so they are never callable
-- as PostgREST RPCs. (We intentionally do NOT use FORCE ROW LEVEL SECURITY on
-- the tables: with plain ENABLE, the owner that these definers run as bypasses
-- RLS, which is exactly what keeps the helpers recursion-free.)
-- =============================================================

create schema if not exists private;
grant usage on schema private to authenticated;

-- Set of fund_ids the current user belongs to.
create or replace function private.user_fund_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select fund_id from public.fund_members where user_id = (select auth.uid());
$$;

-- The current user's role in a fund, or null if not a member.
create or replace function private.current_fund_role(p_fund_id uuid)
returns public.fund_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.fund_members
  where fund_id = p_fund_id and user_id = (select auth.uid());
$$;

-- Is the current user a member of p_fund_id with at least p_min_role?
-- (enum order viewer < member < admin makes `role >= p_min_role` correct.)
create or replace function private.is_fund_member(p_fund_id uuid, p_min_role public.fund_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.fund_members
    where fund_id = p_fund_id
      and user_id = (select auth.uid())
      and role >= p_min_role
  );
$$;

-- Does the current user share at least one fund with p_other? Used by the
-- profiles co-member read policy (so members can see each other's name/email).
create or replace function private.shares_fund_with(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.fund_members me
    join public.fund_members them on them.fund_id = me.fund_id
    where me.user_id = (select auth.uid())
      and them.user_id = p_other
  );
$$;

-- These are only ever invoked by the planner from inside RLS policies (run as
-- the authenticated role). Lock execute down to authenticated; revoke from the
-- rest. (Schema isolation already blocks PostgREST exposure.)
revoke all on function private.user_fund_ids()                        from public;
revoke all on function private.current_fund_role(uuid)                from public;
revoke all on function private.is_fund_member(uuid, public.fund_role) from public;
revoke all on function private.shares_fund_with(uuid)                 from public;

grant execute on function private.user_fund_ids()                        to authenticated;
grant execute on function private.current_fund_role(uuid)                to authenticated;
grant execute on function private.is_fund_member(uuid, public.fund_role) to authenticated;
grant execute on function private.shares_fund_with(uuid)                 to authenticated;
