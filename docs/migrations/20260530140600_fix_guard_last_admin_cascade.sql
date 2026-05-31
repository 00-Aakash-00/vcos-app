-- =============================================================
-- 0007 fix guard_last_admin for fund-delete cascades
-- Deleting a fund cascades to fund_members; the per-row BEFORE DELETE guard
-- would then see the fund's last admin being removed and abort the whole
-- delete, making it impossible for a sole admin to delete their own fund.
-- During a cascade the parent fund row is already gone, so we detect that and
-- allow the membership rows to be removed. Direct leave/remove (fund still
-- present) is still guarded against orphaning.
-- =============================================================

create or replace function public.guard_last_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_count int;
begin
  -- Cascade from a fund deletion: the fund no longer exists, so let it go.
  if tg_op = 'DELETE' and not exists (select 1 from public.funds where id = old.fund_id) then
    return old;
  end if;

  -- Only relevant when the affected row WAS an admin being removed/demoted.
  if old.role <> 'admin' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'UPDATE' and new.role = 'admin' then
    return new;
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
