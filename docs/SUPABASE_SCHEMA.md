# VCOS Supabase Schema

Auth and multi-tenant **funds** (organizations) for VCOS_App. Project `vcos`
(`fedmmmnglouejhlijttl`). Migrations live in `supabase/migrations/` (applied via
`supabase db push`) and are mirrored verbatim in `docs/migrations/`.

## Overview

- **Auth:** Supabase email/password. Email confirmation is **disabled** on the
  remote project (sign-up yields an immediate session). See "Auth config" below.
- **Funds:** organizations. A user belongs to many funds; a fund has many members.
- **Roles:** `viewer` (read-only) < `member` (read/write) < `admin` (manage fund,
  members, invites, settings). The creator becomes an `admin` (tracked by
  `funds.created_by`); a trigger prevents removing/demoting the last admin.
- **Invitations:** tokenized links delivered by email (Resend) plus a copyable
  link. Acceptance is handled by a `SECURITY DEFINER` RPC. **No service-role key
  is required anywhere** — everything runs as `anon` / `authenticated`.
- **Personal context:** the absence of an active fund. No table; `profiles` holds
  the per-user record.

## Applied migrations

| File | Purpose |
|---|---|
| `20260530140000_profiles.sql` | `profiles` table, `set_updated_at()`, `handle_new_user()` signup trigger |
| `20260530140100_funds_and_members.sql` | `fund_role` enum, `funds`, `fund_members`, `guard_last_admin()` trigger |
| `20260530140200_fund_invitations.sql` | `invitation_status` enum, `fund_invitations`, partial-unique pending index |
| `20260530140300_private_helpers.sql` | `private` schema + `SECURITY DEFINER` membership helpers |
| `20260530140400_rls_policies.sql` | All RLS policies |
| `20260530140500_rpcs.sql` | `greatest_fund_role`, `create_fund`, `get_invitation`, `accept_invitation` |
| `20260530140600_fix_guard_last_admin_cascade.sql` | Let `guard_last_admin` allow fund-delete cascades (sole admin can delete their fund) |

## Tables

### `public.profiles`
One row per `auth.users`. Auto-created on signup by `handle_new_user()`.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | FK → `auth.users(id)` ON DELETE CASCADE |
| `email` | text | Denormalized so member lists never read `auth.users` |
| `full_name` | text | From `raw_user_meta_data->>'full_name'` |
| `created_at` / `updated_at` | timestamptz | `updated_at` bumped by trigger |

### `public.funds`
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | `gen_random_uuid()` (unguessable tenant id) |
| `name` | text | 1–120 chars |
| `created_by` | uuid | FK → `profiles(id)` ON DELETE RESTRICT |
| `created_at` / `updated_at` | timestamptz | |

### `public.fund_members`
| Column | Type | Notes |
|---|---|---|
| `fund_id` | uuid | FK → `funds(id)` ON DELETE CASCADE |
| `user_id` | uuid | FK → `profiles(id)` ON DELETE CASCADE |
| `role` | `fund_role` | `viewer` \| `member` \| `admin` (default `member`) |
| `created_at` | timestamptz | |
| PK | `(fund_id, user_id)` | also enforces one membership per user/fund |

Index `fund_members_user_id_idx (user_id)` backs `private.user_fund_ids()`.

### `public.fund_invitations`
| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `fund_id` | uuid | FK → `funds(id)` ON DELETE CASCADE |
| `email` | text | must contain `@` |
| `role` | `fund_role` | invited role |
| `token` | text UNIQUE | `encode(gen_random_bytes(32),'hex')` — 256-bit capability |
| `status` | `invitation_status` | `pending` \| `accepted` \| `revoked` |
| `invited_by` | uuid | FK → `profiles(id)` ON DELETE SET NULL |
| `created_at` / `expires_at` | timestamptz | default expiry now + 7 days |
| `accepted_at` / `accepted_by` | timestamptz / uuid | set on accept |

Partial unique index `(fund_id, lower(email)) WHERE status='pending'` allows at
most one outstanding invite per email per fund (re-invite allowed after
accept/revoke).

## Anti-recursion design (the key decision)

The classic Supabase trap is an RLS policy on `fund_members` that itself queries
`fund_members` → infinite recursion. We avoid it with `SECURITY DEFINER`
functions in a **`private`** schema (not in `config.toml`'s exposed `schemas`, so
never reachable as PostgREST RPCs):

- `private.user_fund_ids() → setof uuid` — funds the current user belongs to.
- `private.current_fund_role(fund_id) → fund_role`
- `private.is_fund_member(fund_id, min_role) → boolean` — enum order makes
  `role >= min_role` an "at least this role" check.
- `private.shares_fund_with(other_uid) → boolean` — backs the co-member profiles
  read policy.

A `SECURITY DEFINER` function runs as its owner (`postgres`) and bypasses RLS on
the tables it reads, so reading `fund_members` from inside one of these helpers
does **not** re-trigger the `fund_members` policy. We deliberately use plain
`ENABLE ROW LEVEL SECURITY` (never `FORCE`) so the owner that the definers run as
keeps bypassing RLS. `auth.uid()` and helper calls are wrapped as
`(select ...)` so the planner evaluates them once per statement. `USAGE` on the
`private` schema is granted only to `authenticated` (the role RLS evaluates as).

## RLS policy summary

- **profiles:** SELECT/UPDATE self (`id = auth.uid()`); SELECT co-members via
  `shares_fund_with(id)`. No INSERT/DELETE policy (trigger + cascade only).
- **funds:** SELECT where member; UPDATE/DELETE admins only. **No INSERT policy** —
  funds are created exclusively through `create_fund()`.
- **fund_members:** SELECT members of your funds; INSERT/UPDATE admins only;
  DELETE = admin **or** self (leave). `guard_last_admin` backstops orphaning.
- **fund_invitations:** SELECT/INSERT/UPDATE for fund admins (INSERT also requires
  `invited_by = auth.uid()`). Revoke = UPDATE `status='revoked'`.

## RPCs

| Function | Grants | Contract |
|---|---|---|
| `create_fund(p_name) → funds` | authenticated | Inserts fund + creator's `admin` membership atomically. |
| `get_invitation(p_token) → table` | **anon**, authenticated | Safe fields only (fund name, role, inviter name, status, expiry, `is_valid`) for the no-auth accept page. Requires the token. |
| `accept_invitation(p_token) → fund_members` | authenticated | Validates status/expiry + **email match vs `auth.email()`**; `FOR UPDATE` lock; upserts membership keeping the higher role; marks accepted. |
| `greatest_fund_role(a,b) → fund_role` | (helper) | Returns the higher of two roles. |

## Edge cases

- **Last-admin lockout:** `guard_last_admin` trigger blocks deleting/demoting the
  final admin (covers self-leave, demotion, and removal). It explicitly allows
  the cascade when the whole fund is deleted (the parent fund row is already
  gone), so a sole admin can still delete their fund.
- **Re-accepting / duplicate invite:** `accept_invitation` keeps the higher role;
  the partial unique index blocks a second pending invite to the same email.
- **Expired / revoked / wrong-email accept:** `accept_invitation` raises distinct,
  user-facing errors; `get_invitation.is_valid` drives the accept-page state.
- **Fund deletion:** cascades remove memberships + invitations.
- **Stale active-fund cookie:** queries scoped to a fund the user left return zero
  rows (RLS fails safe); the app resolves the context back to Personal.

## Auth config

`supabase config push` set the remote project to `enable_confirmations = false`
(immediate session on sign-up), `site_url = http://localhost:3000`, and the
localhost / `app.vcosai.com` redirect allow-list. Re-enable confirmations later
by flipping `[auth.email].enable_confirmations` in `config.toml` and pushing.

## Regenerating types

```bash
supabase gen types typescript --linked --schema public > src/lib/supabase/database.types.ts
```
