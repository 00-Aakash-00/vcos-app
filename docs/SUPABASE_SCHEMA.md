# VCOS Supabase Schema

Auth and multi-tenant **funds** (organizations) for VCOS_App. Project ref
`<your-project-ref>` (the real value lives only in `.env.local`). Migrations live in
`supabase/migrations/` (applied via `supabase db push`) and are mirrored verbatim in
`docs/migrations/`.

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
| `20260530140700_theses.sql` | `theses` table (one per user/fund), `fields`/`extraction` jsonb, RLS via `private.*` |
| `20260531120000_inbound.sql` | Inbound mailboxes + AI pitch extraction (see "Inbound" below) |
| `20260531130000_intake.sql` | Intake `source` (email/manual/website/api) on messages + profiles; `api_keys` (public intake) |
| `20260601120000_company_profiles_unique_message.sql` | Partial unique index on `company_profiles(message_id)` — one profile per inbound message (idempotency at the DB layer) |
| `20260604120000_clarity_diligence.sql` | Clarity DD workspace: `clarity_documents`, `dd_runs`, `dd_run_steps`, `valuations` (FK `company_profiles` at status=`diligence`); service-role writes, clients read-only |
| `20260604130000_dd_step_analysis.sql` | `dd_run_steps.analysis` — each workstream's full deep analysis (Markdown) for the report body; service-role written |
| `20260604140000_generated_documents.sql` | `generated_documents` — agent-generated VC docs (memo, MOU/LOI, valuation model); `content` jsonb re-renders on edit; files in `clarity-documents/generated/` |
| `20260605120000_clarity_doc_types.sql` | `clarity_documents.doc_type` + `structured` — auto-detected data-room class (pitch_deck/cap_table/financials/…) driving parse + per-type guidance (nullable, no CHECK) |
| `20260605130000_clarity_wiki_and_doc_analysis.sql` | Clarity AI document understanding + per-company wiki: per-document enrichment (type, summary, key points, entities) on `clarity_documents`, plus a per-company wiki |
| `20260609120000_clarity_chat.sql` | Clarity "Ask" — per-investment DD chat: saved threads + turns; assistant turns are restartable jobs (planner → investigations → synthesis), live state as jsonb |
| `20260610110000_inbound_message_idempotency.sql` | Partial unique index on `inbound_messages(svix_id)` — message-level idempotency backstop for the webhook's marker-rollback path |
| `20260610120000_terms_studio.sql` | Terms Studio: `term_sheets`, `term_sheet_clauses`, `ts_runs`, `ts_run_steps`, `term_simulations`, `private.term_sheet_in_scope` / `ts_run_in_scope`, `generated_documents.kind += 'term_sheet'` |
| `20260610130000_term_sheet_document.sql` | `term_sheets` gains `storage_path` / `parse_job_id` / `document_markdown` (standalone sheets own their document lifecycle) |
| `20260611120000_flow_scoring.sql` | Flow v2 thesis-match scoring: `deal_scores` (one per profile, result + run state, content fingerprints), `company_profiles.assigned_to` (manual routing) |
| `20260612120000_pulse.sql` | Pulse: `mailboxes.purpose` (per-scope `-updates@` addresses), `company_profiles.status += 'in_portfolio'`, and the portfolio tables (`pulse_companies`, metrics/aliases, updates/files, observations, ledger, state, flags, wiki, briefs/pages, chase drafts) |
| `20260612130000_pulse_file_bucket.sql` | `pulse_update_files` — bucket wiring + intake idempotency (email attachments stay in `inbound-attachments`, manual uploads in `pulse-updates`); the unique pair turns re-runs into 23505 no-ops |
| `20260612140000_pulse_obs_period_unique.sql` | `pulse_observations` one row per (update, metric, `as_of`) — a multi-period KPI series votes/ledgers per period; NULLS NOT DISTINCT keeps period-less mentions to one row |
| `20260613120000_quarter_close.sql` | Quarter Close (`qc_*`): `qc_funds`, `qc_lps`, `qc_lp_flows`, `qc_documents`, `qc_positions`, `qc_position_events`, `qc_marks`, `qc_terms` (Fund Terms Register), `qc_statement_lines`, `qc_runs`/`qc_run_steps`, `qc_discrepancies`, `qc_tear_sheets`, `qc_letters` |
| `20260613130000_quarter_docs_bucket.sql` | Quarter Close storage — private `quarter-docs` bucket (LPA, side letters, admin statements, prior letters); service-role upload, signed-URL download |
| `20260613140000_qc_statement_lines_fix.sql` | Fix `qc_statement_lines` — a line belongs to its LP; allow two UNMATCHED (`lp_id` null) lines per field (revise the unique index / `lp_id` delete behavior) |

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
localhost / your-production-domain redirect allow-list. Re-enable confirmations later
by flipping `[auth.email].enable_confirmations` in `config.toml` and pushing.

## Inbound mailboxes + pitch extraction (`20260531120000_inbound.sql`)

Per-user and per-fund inbound addresses on the catch-all domain. Only the
`localpart` is stored (globally unique); the full address is `localpart || '@' ||
INBOUND_DOMAIN`, built in the app so the domain stays env-driven.

- **`mailboxes`** — `user_id?`/`fund_id?` (exactly-one-scope), `localpart` UNIQUE.
  Minted only by `private.claim_mailbox()` (definer, collision-safe suffixing).
  Localparts: personal = first-initial + last-name (`Aakash Harish` → `aharish`);
  fund = hyphenated slug (`Acme Ventures` → `acme-ventures`); collisions → numeric
  suffix. `compute_localpart(name, kind)` is the single source of truth. Backfilled
  for existing rows; minted forward by `profiles_mint_mailbox` / `funds_mint_mailbox`
  triggers. RLS: own personal, or any fund you belong to.
- **`inbound_events`** — `svix_id` PK, idempotency for the at-least-once webhook. Service-role only.
- **`inbound_messages`** — one row per received email: `mailbox_id`, denorm scope,
  Resend ids, threading headers, `forwarding_chain jsonb`, `status`
  (`received→fetched→parsed→extracted→failed`). RLS select owner/member; written by service role.
- **`inbound_attachments`** — per-attachment: Storage paths, `kind` (`deck`/`other`),
  LlamaParse `parse_job_id`/`parse_status`, persisted `markdown`. RLS via
  `private.message_in_scope()` (definer, non-recursive).
- **`company_profiles`** — the extracted entity: company/pitch/industry/people +
  `fields`/`extraction` jsonb (thesis convention), `status`
  (`extracting→extracted→reviewing→diligence→passed→failed`). Surfaces in Flow, then
  Clarity on `diligence`. RLS select owner/member; UPDATE for owner or fund member (write role).
- **RPCs:** `ensure_my_mailbox()` (authenticated; mints-if-absent backstop),
  `get_fund_mailbox(fund_id)` (membership-checked). **Storage:** private bucket
  `inbound-attachments`; access only via server-minted signed URLs.

## Intake sources + API keys (`20260531130000_intake.sql`)

Generalizes inbound to four **sources**: an intake can arrive by `email` (Resend),
`manual` (a user uploads a deck + notes in-app), `website` (a public form on the
user's/fund's own site), or `api` (a direct API call). All four flow through the
same parse → extract pipeline.

- **`inbound_messages`** gains `source` (default `email`), `notes` (manual note /
  form message), `submission` jsonb (dynamic optional form fields). `resend_email_id`
  and `from_email` are now nullable (non-email intakes have neither). **`company_profiles`**
  gains `source`, copied from its message so the UI can attribute every deal.
- **`api_keys`** — a capability for the public intake endpoint, scoped to a user
  (personal) or fund. Only the SHA-256 **hash** is stored (`token_hash`); the raw
  token is shown once at creation. `token_prefix` is for display. RLS: see your own
  / your funds' keys; create personal keys for yourself or fund keys as a member+;
  revoke = UPDATE `revoked_at`. The public `POST /api/intake` endpoint hashes the
  presented key and resolves the scope via the service client.

## Terms Studio (`20260610120000_terms_studio.sql` + `..130000`)

Deal execution: term-sheet analysis, economics simulation, counter drafting, and
negotiation playbooks. A **`term_sheets`** row carries its own exactly-one-scope
pair (`user_id` XOR `fund_id`) so standalone sheets work without a deal; nullable
`company_profile_id` links one to an investment, and `counter_to_term_sheet_id`
links a drafted counter (`side='issued'`) to the sheet it answers. The document
lives on the sheet (`document_markdown` for paste/draft; `storage_path` +
`parse_job_id` for uploads, completed by `/api/cron/terms`) or via
`clarity_document_id` for data-room sheets.

- **`term_sheet_clauses`** — one row per taxonomy clause (25 ids, CHECK-enforced):
  the verified Cell (verbatim-evidence contract), code-normalized value,
  DETERMINISTIC `severity` (`ok|info|caution|red_flag`, from `src/lib/terms/norms.ts`
  `assess()`, never the model), `walk_away`, plain-English `explanation`
  (analysis) / `rationale` (drafting), `needs_review`.
- **`ts_runs`** / **`ts_run_steps`** — resumable runs (`analysis|draft|playbook`)
  with per-stage step rows (the `dd_runs` conventions, plus the atomic fenced
  claim in `src/lib/terms/orchestrate.ts`). Partial unique on active
  `(term_sheet_id, kind)`.
- **`term_simulations`** — one row per sheet per kind (`waterfall_grid` /
  `dilution_cascade`): the full precomputed E2B grid (16 toggle combos x exit
  ladder) the simulator scrubs client-side; `narrative_templates` are code-built
  sentences from the Python outputs.
- RLS: client SELECT only, scoped via the pair / `private.term_sheet_in_scope` /
  `private.ts_run_in_scope`; all writes are service-role.

## Flow v2 thesis-match scoring (`20260611120000_flow_scoring.sql`)

Every extracted deal gets an evidence-grounded fit analysis against the scope's
thesis. **`deal_scores`** is one row per `company_profiles` row (unique index;
re-scored in place), serving as BOTH the result and the run state:

- Run state: `status` (`queued|running|scored|insufficient|stale|failed`) with
  the `started_at` atomic-claim fence (the `ts_runs` pattern). `stale` keeps the
  old number rendered dimmed while a thesis edit rescores open deals.
- Result: `score` (0-100, computed ONLY in code from grounded per-dimension
  assessments — the `norms.ts` doctrine), `band`, `coverage_pct`,
  `summary_line` (code-built copy), `dimensions` jsonb (verified dual-quote
  assessments), `anti_thesis` jsonb (`conflicts` cap the score at 20; unverified
  `possible` items never cap), `rationale` (citation-audited prose), `pass_note`
  (copy-only draft, never sent).
- Staleness: `thesis_fingerprint` / `profile_fingerprint` / `rubric_version`
  (content sha256s) — drift re-queues; deals in `diligence`/`passed` are frozen.
- RLS: client SELECT with the `company_profiles` scope predicate; all writes
  service-role.

**`company_profiles.assigned_to`** — manual routing target (a fund member),
written through the existing `company_profiles_update` policy.

## Pulse — the portfolio heartbeat (`20260612120000_pulse.sql`)

Founder updates → verified KPI ledger → deterministic flags → cited Monday
brief. Built-in metrics live in code (`src/lib/pulse/metrics.ts`); the DB holds
fund customs and taught aliases.

- **`mailboxes.purpose`** (`deals|updates`): each scope now owns TWO addresses.
  Updates localpart = deals base + `-updates` (`aharish-updates`,
  `acme-ventures-updates`), minted lazily via `ensure_my_updates_mailbox()` /
  `get_fund_updates_mailbox(fund_id)` (same `private.claim_mailbox` machinery,
  now purpose-aware). Webhook routing branches on purpose — deterministic
  string work, never a classifier.
- **`company_profiles.status += 'in_portfolio'`** — terminal promotion state;
  promoted profiles leave Flow scoring and deal routing.
- **`pulse_companies`** — one row per tracked portfolio company (scope pair,
  optional `company_profile_id` provenance, `founder_emails` jsonb as the
  deterministic routing key, cadence + `cadence_due_days` info-rights window).
  `private.pulse_company_in_scope()` is the child-table scope check.
- **`pulse_metrics`** / **`pulse_metric_aliases`** — fund custom metrics
  (retire never deletes) and partner-taught aliases (company-scoped beats
  fund-scoped beats built-ins; `nulls not distinct` unique).
- **`pulse_updates`** — one row per founder update: run state + result (the
  `deal_scores` doctrine), `content_fingerprint` per-scope unique (a second
  forward lands in `sightings`, minting nothing), `started_at` fence,
  `extraction_attempt_count` capped in code → `extraction_stuck`. Null
  `pulse_company_id` = unassigned (partner attributes on /pulse).
  **`pulse_update_files`** — manual/backfill uploads (bucket `pulse-updates`);
  email attachments stay in `inbound_attachments`.
- **`pulse_observations`** — Cell-shaped extraction results, append-only;
  the review queue is `needs_review and reviewed_at is null`.
- **`pulse_ledger`** — the confirmed series, append-only with
  `supersedes_entry_id` restatement chains; `entered_by` = `'auto'` (strict
  policy) or the confirming user. "What we knew when" = filter on `entered_at`.
- **`pulse_company_state`** — E2B computation cache (`computed`,
  `brief_audit_ref` display-rounded numeral-audit reference,
  `ledger_fingerprint` no-op guard). **`pulse_flags`** — pure-code rule engine
  output (open-flag fingerprint dedupe). **`pulse_company_wiki`** — the
  clarity wiki pattern. **`pulse_briefs`** / **`pulse_brief_pages`** — one per
  scope per ISO Monday (unique = cron idempotency), fence-claimed pages with
  `citation_audit`. **`pulse_chase_drafts`** — copy-only nudges (no send code
  exists; `is_sent_draft`/`sent_at` make any future send an auditable change).
- RLS: client SELECT only on everything, scoped via the pair /
  `private.pulse_company_in_scope` / `private.pulse_update_in_scope`; all
  writes are service-role inside scope-checked actions/workers.

## Quarter Close — the LP quarter (`20260613120000_quarter_close.sql` + `..130000`)

LPA → partner-confirmed Fund Terms Register → deterministic E2B fund math →
reconciliation against the admin's statement → cited tear sheets + drafted
letter. Ships under `/vista`. Bucket: `quarter-docs` (private).

- **`qc_funds`** — the LEGAL fund vehicle (scope pair; `public.funds` is the
  tenancy org, one scope may run several vehicles). USD-only CHECK (v1 fence),
  `investment_period_end` denormalized from the confirmed register,
  `style_notes` jsonb is digit-free (code-linted) letter-tone material.
  `private.qc_fund_in_scope()` is the parent scope check; `qc_lp_in_scope` /
  `qc_position_in_scope` / `qc_document_in_scope` / `qc_run_in_scope` chain it.
- **`qc_lps`** — the roster. NO override columns: fee breaks and carry
  exemptions resolve at math-input assembly from confirmed lp-scoped
  `qc_terms` rows and `kind = 'gp_commit'` (no fee, no carry).
  **`qc_lp_flows`** — append-only calls/distributions/recallable
  distributions; `content_fingerprint` per LP makes bulk re-import a no-op.
- **`qc_documents`** — LPA / side letters / admin statements / prior letters;
  side letters partner-attributed via `lp_id` at upload (never a classifier);
  per-fund `content_fingerprint` unique; LlamaParse fields.
- **`qc_positions`** — the deal-identity seam: nullable manual-picked
  `pulse_company_id` (+ denormalized `company_profile_id`); unlinked
  positions get the deterministic economics-only tear sheet.
  **`qc_position_events`** — append-only cost basis; `proceeds` events carry
  explicit `cost_relieved_usd` so realized P&L is data, never allocation.
- **`qc_marks`** — partner-entered ONLY (`entered_by` NOT NULL, on delete
  restrict); restatements append superseding rows (`superseded` +
  `supersedes_mark_id`); live row = un-superseded per (position, period);
  `carried_forward` records the explicit hold action.
- **`qc_terms`** — the Fund Terms Register: 24-key CHECK taxonomy, Cell jsonb
  + `normalized` (lpa-norms), deterministic `severity`, NOTHING auto-confirms
  (policy pins autoEnter false). `lp_id` non-null = side-letter override.
  Unique (fund, term_key, lp_id) NULLS NOT DISTINCT. Math reads CONFIRMED
  rows only.
- **`qc_statement_lines`** — machine-read admin statement lines with verbatim
  `evidence`; grounded + digit-matched lines enter reconciliation, the rest
  queue for partner confirmation and are excluded until confirmed.
- **`qc_runs`/`qc_run_steps`** — the `ts_runs` machine + `attempt_count` and
  `inputs_fingerprint` (identical-input assemble short-circuits). Active-run
  partial unique over (fund, kind, period_end, document_id) NULLS NOT
  DISTINCT. Kinds: `register` (per doc), `statement` (per doc), `assemble`
  (per quarter).
- **`qc_discrepancies`** — pure-code reconciliation output, typed codes
  (incl. `*_not_modeled` fences); never auto-adjusted, never blocks assembly;
  resolution is a partner action with a note.
- **`qc_tear_sheets`** — per (run, position), fence-claimed like
  `pulse_brief_pages`, citation/numeral audits + `used_template` fallback.
  **`qc_letters`** — one per assemble run; `draft_markdown` /
  `edited_markdown`; NO send columns (the chase-drafts doctrine).
- **`generated_documents.kind`** += `'lp_letter', 'quarter_pack'`.
- RLS: client SELECT only on all 14 tables via the helper chain; every write
  is service-role inside scope-checked actions/workers
  (`scripts/quarter-rls-probe.mts` proves owner/stranger/anon/write).

## Regenerating types

```bash
supabase gen types typescript --linked --schema public > src/lib/supabase/database.types.ts
```
