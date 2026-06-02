-- =============================================================
-- 0009 intake sources + API keys
-- Generalizes inbound_messages from "email only" to a unified INTAKE that also
-- carries manually-added deals and public form/API submissions. Every intake (and
-- the company_profile it yields) records its `source` so the UI can attribute it
-- (from email / manually added / from website / from API). Adds api_keys so users
-- and funds can expose a public intake endpoint on their own website.
-- =============================================================

-- ---------- intake source on messages + profiles ------------
-- Email-specific columns become nullable (manual/api/website intakes have no
-- Resend id or sender). mailbox_id stays required: every intake targets a mailbox.
alter table public.inbound_messages alter column resend_email_id drop not null;
alter table public.inbound_messages alter column from_email     drop not null;

alter table public.inbound_messages
  add column source     text not null default 'email'
    check (source in ('email', 'manual', 'website', 'api')),
  add column notes      text,                     -- manual notes / form message
  add column submission jsonb;                    -- dynamic optional fields from a public form

alter table public.company_profiles
  add column source text not null default 'email'
    check (source in ('email', 'manual', 'website', 'api'));

-- ---------- api_keys ----------------------------------------
-- A capability for a public intake endpoint, scoped to a user (personal) or fund.
-- We store only the SHA-256 hash of the key; the raw token is shown once at
-- creation. The public endpoint hashes the presented token and looks it up here.
create table public.api_keys (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid references public.profiles (id) on delete cascade,  -- personal scope
  fund_id      uuid references public.funds (id)    on delete cascade,  -- fund scope
  token_hash   text not null unique,                -- sha256(raw token), hex
  token_prefix text not null,                        -- e.g. "vcos_live_ab12" for display
  label        text,
  created_by   uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz,
  constraint api_keys_one_scope check (num_nonnulls(user_id, fund_id) = 1)
);

create index api_keys_user_idx on public.api_keys (user_id) where user_id is not null;
create index api_keys_fund_idx on public.api_keys (fund_id) where fund_id is not null;

alter table public.api_keys enable row level security;

-- See your own personal keys, or your funds' keys.
create policy api_keys_select on public.api_keys
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or fund_id in (select private.user_fund_ids())
  );

-- Create a personal key for yourself, or a fund key if you're a fund member with
-- write access (>= member). created_by must be you.
create policy api_keys_insert on public.api_keys
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and (
      (user_id = (select auth.uid()) and fund_id is null)
      or (user_id is null and (select private.is_fund_member(fund_id, 'member')))
    )
  );

-- Revoke (UPDATE) your own personal keys or your funds' keys (member+).
create policy api_keys_update on public.api_keys
  for update to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_fund_member(fund_id, 'member'))
  )
  with check (
    user_id = (select auth.uid())
    or (select private.is_fund_member(fund_id, 'member'))
  );

create policy api_keys_delete on public.api_keys
  for delete to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_fund_member(fund_id, 'member'))
  );
