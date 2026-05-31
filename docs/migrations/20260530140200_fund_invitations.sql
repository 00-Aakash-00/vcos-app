-- =============================================================
-- 0003 fund_invitations
-- Tokenized email invitations. The token is a 256-bit capability used by the
-- (no-auth) accept page lookup. A partial unique index enforces at most one
-- outstanding (pending) invite per email per fund, while still allowing a fresh
-- invite after a prior one is accepted or revoked.
-- =============================================================

create extension if not exists pgcrypto with schema extensions;

create type public.invitation_status as enum ('pending', 'accepted', 'revoked');

create table public.fund_invitations (
  id          uuid primary key default gen_random_uuid(),
  fund_id     uuid not null references public.funds (id) on delete cascade,
  email       text not null check (position('@' in email) > 1),
  role        public.fund_role not null default 'member',
  token       text not null unique default encode(extensions.gen_random_bytes(32), 'hex'),
  status      public.invitation_status not null default 'pending',
  invited_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null
);

create index fund_invitations_fund_id_idx on public.fund_invitations (fund_id);

create unique index fund_invitations_one_pending_per_email
  on public.fund_invitations (fund_id, lower(email))
  where status = 'pending';

alter table public.fund_invitations enable row level security;
