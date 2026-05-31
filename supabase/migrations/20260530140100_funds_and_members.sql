-- =============================================================
-- 0002 funds + fund_members
-- Funds are organizations. A user belongs to many funds with a role.
-- Enum declaration order (viewer < member < admin) makes `role >= min_role`
-- a correct "at least this role" check. The creator becomes an admin via the
-- create_fund() RPC; created_by tracks ownership. A trigger prevents removing
-- or demoting the last admin (no lockout).
-- =============================================================

create type public.fund_role as enum ('viewer', 'member', 'admin');

create table public.funds (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(trim(name)) between 1 and 120),
  created_by  uuid not null references public.profiles (id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.fund_members (
  fund_id     uuid not null references public.funds (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  role        public.fund_role not null default 'member',
  created_at  timestamptz not null default now(),
  primary key (fund_id, user_id)
);

-- Hot path: "which funds does this user belong to" (private.user_fund_ids()).
create index fund_members_user_id_idx on public.fund_members (user_id);

alter table public.funds        enable row level security;
alter table public.fund_members enable row level security;

create trigger funds_set_updated_at
  before update on public.funds
  for each row execute function public.set_updated_at();

-- Block removing or demoting the final admin of a fund. SECURITY DEFINER so the
-- admin count sees every row regardless of the caller's RLS. Fires BEFORE the
-- change, so the affected row is still counted with its OLD role.
create or replace function public.guard_last_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_count int;
begin
  -- Only relevant when the affected row WAS an admin being removed/demoted.
  if old.role <> 'admin' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'UPDATE' and new.role = 'admin' then
    return new; -- still an admin, nothing lost
  end if;

  select count(*) into v_admin_count
  from public.fund_members
  where fund_id = old.fund_id and role = 'admin';

  if v_admin_count <= 1 then
    raise exception 'Cannot remove or demote the last admin of a fund'
      using errcode = 'check_violation';
  end if;

  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger fund_members_guard_last_admin
  before update or delete on public.fund_members
  for each row execute function public.guard_last_admin();
