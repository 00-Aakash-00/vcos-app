-- =============================================================
-- Email verification: a 6-digit one-time code on top of Supabase auth.
-- Sign-up mints a session immediately (email confirmations are disabled in the
-- project), so nothing today proves the person owns the address they typed. This
-- adds a second gate: a short-lived code we mail and they type back.
--
-- Three pieces of state, on purpose:
--   auth.users.raw_app_meta_data  is AUTHORITATIVE. It is the only store that
--                                 reaches the JWT, so the proxy reads the gate
--                                 off the token with no database round trip.
--   profiles.email_verified_at    is a human-readable audit timestamp. Nothing
--                                 gates on it.
--   email_verifications           holds the live code, and is service-role only.
-- =============================================================

alter table public.profiles add column email_verified_at timestamptz;

comment on column public.profiles.email_verified_at is
  'Audit timestamp: when this account cleared the emailed one-time code. The gate reads app_metadata.email_otp_verified, not this column.';

-- Backfill the audit timestamp for every existing row.
update public.profiles set email_verified_at = now() where email_verified_at is null;

-- Backfill the store the gate actually reads. Without this, applying the
-- migration locks every pre-existing account out of the whole dashboard: the
-- proxy would find no claim on their token and bounce them to /verify-email.
-- The gate applies to accounts created from here on, not retroactively.
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                           || '{"email_otp_verified": true}'::jsonb
 where raw_app_meta_data ->> 'email_otp_verified' is distinct from 'true';

create table public.email_verifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  code_hash   text not null,
  salt        text not null,
  expires_at  timestamptz not null,
  attempts    int not null default 0,
  consumed_at timestamptz,
  created_at  timestamptz not null default now()
);

-- Issue reads the newest unconsumed row (resend cooldown) and counts the last
-- hour (throttle); verify reads the newest unconsumed row. Both are this index.
create index email_verifications_user_created_idx
  on public.email_verifications (user_id, created_at desc);

alter table public.email_verifications enable row level security;

-- RLS on, and deliberately ZERO policies. The signed-in user is exactly the
-- person we are challenging, so the code must never be reachable from their own
-- session: with RLS enabled and no policy, anon and authenticated select nothing.
-- Every read and write goes through the service client in src/lib/auth/otp.ts.
-- Only the scrypt hash and its salt are stored, so the plaintext code exists in
-- one place only, the email we sent.
comment on table public.email_verifications is
  'Live one-time codes, scrypt-hashed. Service-role only: no RLS policies, written from src/lib/auth/otp.ts.';

-- Charging an attempt has to be ONE statement Postgres evaluates itself.
-- PostgREST cannot express `attempts = attempts + 1` as a column expression, so
-- the caller could only send a literal it computed in JS from an earlier SELECT.
-- Parallel guesses then all read the same count and all write the same number:
-- a burst of them costs a single attempt, and the 5-attempt cap stops meaning
-- anything against someone who signed up with an address they do not own. Here
-- the increment AND the cap live in the same UPDATE, so the count is read and
-- written under the row lock and every guess pays. No row back (a null return)
-- means the cap is spent, or the row was consumed or expired underneath us.
create or replace function public.charge_verification_attempt(p_id uuid, p_max int)
returns int
language sql
security definer
set search_path = ''
as $$
  update public.email_verifications
     set attempts = attempts + 1
   where id = p_id
     and attempts < p_max
     and consumed_at is null
     and expires_at > now()
  returning attempts;
$$;

-- The same rule as the table above: the person being challenged must never be
-- able to spend (or inspect) their own attempts. Service-role only.
revoke all     on function public.charge_verification_attempt(uuid, int) from public, anon, authenticated;
grant  execute on function public.charge_verification_attempt(uuid, int) to service_role;
