-- =============================================================
-- 0008 inbound mailboxes + AI pitch extraction
-- Per-user and per-fund inbound mailboxes on the catch-all domain (vcosai.com).
-- Resend posts every localpart to one webhook; we mint mailboxes in OUR db and
-- route by localpart. Only the localpart is stored — the full address is derived
-- in the app from INBOUND_DOMAIN, so the domain stays env-driven (never in SQL).
--
-- Tables: mailboxes, inbound_events (idempotency), inbound_messages,
-- inbound_attachments, company_profiles (the extracted entity).
-- Authorization mirrors theses/funds: personal rows are owner-only; fund rows are
-- readable by every member, via the private.* SECURITY DEFINER helpers (so no
-- policy queries the table it protects -> no recursion). Inbound rows are written
-- by the service role (the webhook is unauthenticated), so there is no client
-- INSERT policy; clients only SELECT (and UPDATE company_profiles status/review).
-- Mailbox minting is system-driven via private.claim_mailbox (collision-safe).
-- =============================================================

-- ---------- localpart computation (single source of truth) ----------
-- personal: firstInitial + lastName (Aakash Harish -> aharish); single token ->
-- whole token; non-ascii stripped. fund: hyphenated slug (Acme Ventures -> acme-
-- ventures). Returns null when nothing usable remains (caller falls back).
create or replace function private.compute_localpart(p_name text, p_kind text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v       text;
  tokens  text[];
  base    text;
begin
  if p_kind = 'fund' then
    v := lower(coalesce(p_name, ''));
    v := regexp_replace(v, '[^a-z0-9]+', '-', 'g'); -- runs of non-alnum -> single hyphen
    v := trim(both '-' from v);
    return nullif(v, '');
  end if;

  -- personal
  v := lower(coalesce(p_name, ''));
  v := regexp_replace(v, '[^a-z0-9 ]+', '', 'g'); -- keep alnum + spaces (post-lowercase)
  v := trim(v);
  if v = '' then
    return null;
  end if;
  tokens := regexp_split_to_array(v, '\s+');
  if array_length(tokens, 1) = 1 then
    base := tokens[1];
  else
    base := left(tokens[1], 1) || tokens[array_length(tokens, 1)];
  end if;
  return nullif(base, '');
end;
$$;

-- ---------- mailboxes ---------------------------------------
create table public.mailboxes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references public.profiles (id) on delete cascade,  -- set => personal
  fund_id     uuid references public.funds (id)    on delete cascade,  -- set => fund
  localpart   text not null,
  created_at  timestamptz not null default now(),
  constraint mailboxes_one_scope check (num_nonnulls(user_id, fund_id) = 1),
  constraint mailboxes_localpart_format check (localpart ~ '^[a-z0-9][a-z0-9-]*$')
);

comment on table public.mailboxes is
  'Inbound addresses. localpart is globally unique; full address is localpart || @ || INBOUND_DOMAIN, built in the app.';

-- One global localpart namespace (users + funds share it), one mailbox per scope.
create unique index mailboxes_localpart_uniq on public.mailboxes (localpart);
create unique index mailboxes_user_uniq on public.mailboxes (user_id) where user_id is not null;
create unique index mailboxes_fund_uniq on public.mailboxes (fund_id) where fund_id is not null;

alter table public.mailboxes enable row level security;

-- Read your own personal mailbox, or any mailbox of a fund you belong to.
create policy mailboxes_select on public.mailboxes
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );
-- No INSERT/UPDATE/DELETE policy: mailboxes are minted only via claim_mailbox (definer).

-- ---------- minting (collision-safe, idempotent) ------------
-- Insert localpart, base, base1, base2 ... until one is free. If the scope already
-- owns a mailbox, return it (idempotent ensure). SECURITY DEFINER: bypasses the
-- mailboxes RLS so it can insert and read regardless of caller.
create or replace function private.claim_mailbox(p_user_id uuid, p_fund_id uuid, p_base text)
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
      insert into public.mailboxes (user_id, fund_id, localpart)
      values (p_user_id, p_fund_id, v_candidate)
      returning * into v_row;
      return v_row;
    exception when unique_violation then
      -- Either the scope already has a mailbox (return it), or the localpart is
      -- taken by someone else (bump the suffix and retry).
      if p_user_id is not null then
        select * into v_row from public.mailboxes where user_id = p_user_id;
        if found then return v_row; end if;
      elsif p_fund_id is not null then
        select * into v_row from public.mailboxes where fund_id = p_fund_id;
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
  select * into v_row from public.mailboxes where user_id = p_user_id;
  if found then return v_row; end if;

  -- Prefer full_name; fall back to the email localpart, then 'user'.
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
  select * into v_row from public.mailboxes where fund_id = p_fund_id;
  if found then return v_row; end if;

  select name into v_name from public.funds where id = p_fund_id;
  v_base := private.compute_localpart(coalesce(v_name, ''), 'fund');
  return private.claim_mailbox(null, p_fund_id, v_base);
end;
$$;

-- Mint on profile/fund creation (additive triggers; the existing
-- handle_new_user/create_fund stay untouched).
create or replace function public.mint_personal_mailbox()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.ensure_personal_mailbox(new.id);
  return new;
end;
$$;

create trigger profiles_mint_mailbox
  after insert on public.profiles
  for each row execute function public.mint_personal_mailbox();

create or replace function public.mint_fund_mailbox()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.ensure_fund_mailbox(new.id);
  return new;
end;
$$;

create trigger funds_mint_mailbox
  after insert on public.funds
  for each row execute function public.mint_fund_mailbox();

-- Backfill every existing profile and fund.
do $$
declare r record;
begin
  for r in select id from public.profiles loop
    perform private.ensure_personal_mailbox(r.id);
  end loop;
  for r in select id from public.funds loop
    perform private.ensure_fund_mailbox(r.id);
  end loop;
end;
$$;

-- Read-time backstops (defensive: guarantee a mailbox exists when viewed).
create or replace function public.ensure_my_mailbox()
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
  return private.ensure_personal_mailbox(v_uid);
end;
$$;

revoke all     on function public.ensure_my_mailbox() from public;
grant  execute on function public.ensure_my_mailbox() to authenticated;

create or replace function public.get_fund_mailbox(p_fund_id uuid)
returns public.mailboxes
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_fund_member(p_fund_id, 'viewer')) then
    raise exception 'Not a member of this fund' using errcode = '42501';
  end if;
  return private.ensure_fund_mailbox(p_fund_id);
end;
$$;

revoke all     on function public.get_fund_mailbox(uuid) from public;
grant  execute on function public.get_fund_mailbox(uuid) to authenticated;

-- ---------- inbound_events (idempotency) --------------------
-- Svix is at-least-once; dedup on svix-id. Service-role only (no policy).
create table public.inbound_events (
  svix_id         text primary key,
  resend_email_id text,
  seen_at         timestamptz not null default now()
);
alter table public.inbound_events enable row level security;

-- ---------- inbound_messages --------------------------------
create table public.inbound_messages (
  id               uuid primary key default gen_random_uuid(),
  mailbox_id       uuid not null references public.mailboxes (id) on delete cascade,
  user_id          uuid references public.profiles (id) on delete cascade, -- denorm scope (mirrors mailbox)
  fund_id          uuid references public.funds (id)    on delete cascade,
  resend_email_id  text not null,
  svix_id          text,
  message_id       text,
  in_reply_to      text,
  references_ids   text[],
  from_name        text,
  from_email       text,
  to_addrs         text[],
  cc_addrs         text[],
  subject          text,
  body_text        text,
  body_html        text,
  raw_headers      jsonb,
  forwarding_chain jsonb not null default '[]'::jsonb,  -- [{name,email,role}], deterministic from headers
  status           text  not null default 'received'
                     check (status in ('received', 'fetched', 'parsed', 'extracted', 'failed')),
  error            text,
  received_at      timestamptz not null default now(),
  processed_at     timestamptz,
  constraint inbound_messages_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

create index inbound_messages_mailbox_idx on public.inbound_messages (mailbox_id);
create index inbound_messages_resend_idx  on public.inbound_messages (resend_email_id);
create index inbound_messages_user_idx    on public.inbound_messages (user_id) where user_id is not null;
create index inbound_messages_fund_idx    on public.inbound_messages (fund_id) where fund_id is not null;
create index inbound_messages_status_idx  on public.inbound_messages (status);

alter table public.inbound_messages enable row level security;

create policy inbound_messages_select on public.inbound_messages
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );
-- No client write policy: rows are written by the service role (the webhook is unauthenticated).

-- Non-recursive scope check for the attachments policy (attachments only carry message_id).
create or replace function private.message_in_scope(p_message_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.inbound_messages m
    where m.id = p_message_id
      and ( m.user_id = (select auth.uid()) or m.fund_id in (select private.user_fund_ids()) )
  );
$$;

revoke all     on function private.message_in_scope(uuid) from public;
grant  execute on function private.message_in_scope(uuid) to authenticated;

-- ---------- inbound_attachments -----------------------------
create table public.inbound_attachments (
  id                   uuid primary key default gen_random_uuid(),
  message_id           uuid not null references public.inbound_messages (id) on delete cascade,
  resend_attachment_id text,
  filename             text,
  content_type         text,
  content_length       bigint,
  kind                 text not null default 'other' check (kind in ('deck', 'other')),
  storage              text not null default 'supabase_storage', -- 'supabase_storage' | 'bytea' (future)
  storage_path         text,  -- original file in the inbound-attachments bucket
  pdf_path             text,  -- normalized PDF (if converted)
  parse_job_id         text,  -- LlamaParse job id
  parse_status         text not null default 'queued'
                         check (parse_status in ('queued', 'converting', 'parsing', 'parsed', 'skipped', 'failed')),
  markdown             text,  -- persisted LlamaParse output (beats the 48h TTL)
  error                text,
  created_at           timestamptz not null default now()
);

create index inbound_attachments_message_idx on public.inbound_attachments (message_id);
create index inbound_attachments_parse_idx   on public.inbound_attachments (parse_status);

alter table public.inbound_attachments enable row level security;

create policy inbound_attachments_select on public.inbound_attachments
  for select to authenticated
  using ( (select private.message_in_scope(message_id)) );
-- No client write policy: service role only.

-- ---------- company_profiles (the extracted entity) ---------
-- Mirrors the theses fields/extraction jsonb convention so ThesisReview-style
-- components render it. Surfaces in Flow at status='extracted'/'reviewing', and
-- in Clarity once moved to status='diligence'.
create table public.company_profiles (
  id               uuid primary key default gen_random_uuid(),
  message_id       uuid references public.inbound_messages (id) on delete cascade, -- provenance
  user_id          uuid references public.profiles (id) on delete cascade,
  fund_id          uuid references public.funds (id)    on delete cascade,
  company_name     text,
  website          text,
  domain           text,
  elevator_pitch   text,   -- "we build X for Y so they can Z"
  industry         text,
  business_model   text,
  stage            text,
  location         text,
  people           jsonb not null default '[]'::jsonb,  -- [{name,role,evidence,...}]
  forwarding_chain jsonb not null default '[]'::jsonb,  -- [{name,email,role}]
  fields           jsonb not null default '{}'::jsonb,  -- full Cell-wrapped extraction (thesis convention)
  extraction       jsonb,                               -- {model, uncertainFields, confidenceByField, extractedAt}
  status           text  not null default 'extracted'
                     check (status in ('extracting', 'extracted', 'reviewing', 'diligence', 'passed', 'failed')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint company_profiles_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

create index company_profiles_message_idx on public.company_profiles (message_id);
create index company_profiles_user_idx    on public.company_profiles (user_id) where user_id is not null;
create index company_profiles_fund_idx    on public.company_profiles (fund_id) where fund_id is not null;
create index company_profiles_status_idx  on public.company_profiles (status);

alter table public.company_profiles enable row level security;

create trigger company_profiles_set_updated_at
  before update on public.company_profiles
  for each row execute function public.set_updated_at();

create policy company_profiles_select on public.company_profiles
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );

-- Review actions (move to diligence, edit confirmed fields): owner, or fund
-- member with write role (>= member). Viewers are read-only. Inserts come from
-- the service role (extraction pipeline).
create policy company_profiles_update on public.company_profiles
  for update to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_fund_member(fund_id, 'member'))
  )
  with check (
    user_id = (select auth.uid())
    or (select private.is_fund_member(fund_id, 'member'))
  );

-- ---------- storage bucket ----------------------------------
-- Private bucket; access only via server-minted signed URLs (service role
-- uploads, signed URLs download). No storage.objects policy => locked down.
insert into storage.buckets (id, name, public)
values ('inbound-attachments', 'inbound-attachments', false)
on conflict (id) do nothing;
