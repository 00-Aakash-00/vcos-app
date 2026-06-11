-- =============================================================
-- 0014 Clarity "Ask" — per-investment due-diligence chat
-- Multiple saved threads per investment; each thread holds user turns and
-- assistant turns. An assistant turn is a short-lived, RESTARTABLE job executed
-- by the chat worker (planner -> parallel investigations -> synthesis), so its
-- live state (plan, activity feed, citations, tool log) lives as jsonb on the
-- message row itself — no steps table (dd_run_steps exists only because DD
-- workstreams resume independently; a chat turn is cheaper to restart whole).
--
-- Conventions mirror 0011 (clarity_diligence): service-role writes only, client
-- SELECT via private.* SECURITY DEFINER helpers, text+CHECK status (small,
-- worker-owned sets), jsonb for AI/extensible fields, set_updated_at trigger,
-- ENABLE (never FORCE) RLS, (select ...)-wrapped helpers in policies, partial
-- unique index as the active-turn idempotency lever (dd_runs_active_uniq).
-- =============================================================

-- ---------- clarity_chat_threads (one saved conversation) ----------
create table public.clarity_chat_threads (
  id                 uuid primary key default gen_random_uuid(),
  company_profile_id uuid not null references public.company_profiles (id) on delete cascade,
  title              text,                                -- deterministic, from the first question
  last_message_at    timestamptz not null default now(),  -- thread-list ordering; bumped per turn
  created_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index clarity_chat_threads_profile_idx
  on public.clarity_chat_threads (company_profile_id, last_message_at desc);

alter table public.clarity_chat_threads enable row level security;

create trigger clarity_chat_threads_set_updated_at
  before update on public.clarity_chat_threads
  for each row execute function public.set_updated_at();

create policy clarity_chat_threads_select on public.clarity_chat_threads
  for select to authenticated
  using ( (select private.company_profile_in_scope(company_profile_id)) );
-- No client write policy: threads are created by the send server action (service role).

-- ---------- chat_thread_in_scope (threads table now exists) ----------
-- "Is this chat thread visible?" — for clarity_chat_messages, which only carry thread_id.
create or replace function private.chat_thread_in_scope(p_thread_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.clarity_chat_threads t
    join public.company_profiles cp on cp.id = t.company_profile_id
    where t.id = p_thread_id
      and ( cp.user_id = (select auth.uid()) or cp.fund_id in (select private.user_fund_ids()) )
  );
$$;

revoke all     on function private.chat_thread_in_scope(uuid) from public;
grant  execute on function private.chat_thread_in_scope(uuid) to authenticated;

-- ---------- clarity_chat_messages (user turns + assistant turns) ----------
-- User rows are inert (status 'succeeded' at insert). Assistant rows carry the
-- full turn lifecycle; updated_at doubles as the worker heartbeat (every live
-- activity write bumps it via the trigger), which the cron sweep reads to decide
-- whether a 'running' turn is orphaned and must be restarted.
create table public.clarity_chat_messages (
  id          uuid primary key default gen_random_uuid(),
  thread_id   uuid not null references public.clarity_chat_threads (id) on delete cascade,
  role        text not null check (role in ('user', 'assistant')),
  status      text not null default 'succeeded'
                check (status in ('queued', 'running', 'succeeded', 'failed')),
  content     text,                                 -- markdown; null while an assistant turn runs
  plan        jsonb,                                -- planner output { rationale, mode, investigations:[{title,question,method,status}] }
  activity    jsonb not null default '[]'::jsonb,   -- live event feed [{at,kind,label,investigation?,tool?}]
  citations   jsonb not null default '[]'::jsonb,   -- [{kind,label,ref}] derived from tool logs in code
  tool_log    jsonb not null default '[]'::jsonb,   -- verbatim {tool,input}[] audit trail (human verification)
  tokens      int,
  error       text,
  started_at  timestamptz,
  finished_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index clarity_chat_messages_thread_idx
  on public.clarity_chat_messages (thread_id, created_at);
create index clarity_chat_messages_pending_idx
  on public.clarity_chat_messages (status)
  where status in ('queued', 'running');
-- At most ONE in-flight assistant turn per thread (queued/running) — the same
-- idempotency lever as dd_runs_active_uniq.
create unique index clarity_chat_messages_active_uniq
  on public.clarity_chat_messages (thread_id)
  where role = 'assistant' and status in ('queued', 'running');

alter table public.clarity_chat_messages enable row level security;

create trigger clarity_chat_messages_set_updated_at
  before update on public.clarity_chat_messages
  for each row execute function public.set_updated_at();

create policy clarity_chat_messages_select on public.clarity_chat_messages
  for select to authenticated
  using ( (select private.chat_thread_in_scope(thread_id)) );
-- No client write policy: the send action + chat worker (service role) own message state.
