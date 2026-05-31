-- =============================================================
-- 0006 RPCs (public schema, callable from the app)
-- create_fund      -> atomic fund + admin membership
-- get_invitation   -> safe, no-auth lookup for the accept page
-- accept_invitation-> validate + join, handled as definer (invitee isn't a
--                     member yet, so it can't rely on the insert policy)
-- All run as definer; none require the service-role key.
-- =============================================================

-- "Keep the higher role" helper for re-accepting an invite you already hold.
create or replace function public.greatest_fund_role(a public.fund_role, b public.fund_role)
returns public.fund_role
language sql
immutable
set search_path = ''
as $$ select case when a >= b then a else b end $$;

-- ---------- create_fund -------------------------------------
create or replace function public.create_fund(p_name text)
returns public.funds
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_fund public.funds;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Fund name is required' using errcode = 'check_violation';
  end if;

  insert into public.funds (name, created_by)
  values (trim(p_name), v_uid)
  returning * into v_fund;

  insert into public.fund_members (fund_id, user_id, role)
  values (v_fund.id, v_uid, 'admin');

  return v_fund;
end;
$$;

revoke all     on function public.create_fund(text) from public;
grant  execute on function public.create_fund(text) to authenticated;

-- ---------- get_invitation (no-auth accept page) -----------
-- Returns ONLY safe display fields for a token. Requires the 256-bit token, so
-- this is a capability lookup; it never lists invites or leaks emails.
create or replace function public.get_invitation(p_token text)
returns table (
  fund_id         uuid,
  fund_name       text,
  role            public.fund_role,
  invited_by_name text,
  status          public.invitation_status,
  expires_at      timestamptz,
  is_valid        boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    i.fund_id,
    f.name,
    i.role,
    p.full_name,
    i.status,
    i.expires_at,
    (i.status = 'pending' and i.expires_at > now()) as is_valid
  from public.fund_invitations i
  join public.funds f        on f.id = i.fund_id
  left join public.profiles p on p.id = i.invited_by
  where i.token = p_token;
$$;

revoke all     on function public.get_invitation(text) from public;
grant  execute on function public.get_invitation(text) to anon, authenticated;

-- ---------- accept_invitation -------------------------------
create or replace function public.accept_invitation(p_token text)
returns public.fund_members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid          uuid := (select auth.uid());
  v_email        text := lower((select auth.email()));
  v_inv          public.fund_invitations;
  v_member       public.fund_members;
  v_existing     public.fund_role;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  -- Lock the invite to serialize concurrent accepts.
  select * into v_inv from public.fund_invitations
  where token = p_token
  for update;

  if not found then
    raise exception 'Invitation not found' using errcode = 'no_data_found';
  end if;
  if v_inv.status = 'revoked' then
    raise exception 'This invitation has been revoked' using errcode = 'check_violation';
  end if;
  if v_inv.status = 'accepted' then
    raise exception 'This invitation has already been accepted' using errcode = 'check_violation';
  end if;
  if v_inv.expires_at <= now() then
    raise exception 'This invitation has expired' using errcode = 'check_violation';
  end if;
  if lower(v_inv.email) <> v_email then
    raise exception 'This invitation was sent to a different email address'
      using errcode = 'check_violation';
  end if;

  select role into v_existing from public.fund_members
  where fund_id = v_inv.fund_id and user_id = v_uid;

  if found then
    -- Already a member: raise role only if the invite is higher; never demote.
    update public.fund_members
      set role = public.greatest_fund_role(v_existing, v_inv.role)
      where fund_id = v_inv.fund_id and user_id = v_uid
      returning * into v_member;
  else
    insert into public.fund_members (fund_id, user_id, role)
      values (v_inv.fund_id, v_uid, v_inv.role)
      returning * into v_member;
  end if;

  update public.fund_invitations
    set status = 'accepted', accepted_at = now(), accepted_by = v_uid
    where id = v_inv.id;

  return v_member;
end;
$$;

revoke all     on function public.accept_invitation(text) from public;
grant  execute on function public.accept_invitation(text) to authenticated;
