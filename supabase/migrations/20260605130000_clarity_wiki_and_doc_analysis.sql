-- =============================================================
-- 0013 Clarity AI document understanding + per-company wiki
-- Two layers on top of the data room:
--   1. Per-document AI enrichment. After a document is parsed to markdown, an AI
--      worker classifies its type, writes a summary, and extracts key points /
--      entities / period. New columns on clarity_documents (nullable; backfilled by
--      the enrich worker, so existing rows are picked up by the cron sweep).
--   2. One compounding knowledge "wiki" per investment (Karpathy's LLM-Wiki idea):
--      a maintained markdown knowledge base re-synthesized from the per-doc summaries
--      whenever the data room changes. The DD subagents read it instead of
--      re-deriving everything from raw docs each run.
--
-- Conventions mirror 0011 (clarity_diligence): service-role writes, client SELECT
-- only via private.company_profile_in_scope, plain ENABLE (never FORCE) RLS,
-- set_updated_at trigger, jsonb for AI/extensible fields. Enums for the new doc
-- columns are validated in TypeScript (no CHECK) so adding a value needs no
-- migration — same choice as doc_type in 0012. The wiki status keeps a CHECK (a
-- small, stable set the worker owns). The source column + its CHECK are untouched:
-- classification provenance lives entirely in the new doc_type_source column.
-- =============================================================

-- ---------- clarity_documents: per-document AI enrichment ----------
alter table public.clarity_documents add column if not exists summary text;
alter table public.clarity_documents add column if not exists analysis jsonb;
-- analysis: { key_points: text[], entities: text[], period: text, type_confidence: number }

-- Provenance of doc_type so the AI never clobbers a manual override:
--   'heuristic' (filename guess at upload) -> 'ai' (content classification) -> 'user' (override).
alter table public.clarity_documents add column if not exists doc_type_source text not null default 'heuristic';

-- Lifecycle of the AI enrichment, independent of parse_status:
--   'pending' -> 'running' -> 'done' | 'failed'. The cron sweep re-kicks pending/failed/stuck.
alter table public.clarity_documents add column if not exists analysis_status text not null default 'pending';

create index if not exists clarity_documents_analysis_idx
  on public.clarity_documents (analysis_status);

-- ---------- clarity_company_wiki: one knowledge artifact per investment ----------
-- company_profile_id is the PRIMARY KEY: exactly one wiki row per investment, and it
-- supports upsert(onConflict: 'company_profile_id') from the rebuild worker.
create table if not exists public.clarity_company_wiki (
  company_profile_id uuid primary key references public.company_profiles (id) on delete cascade,
  markdown   text,                                   -- the maintained wiki (UI + agent context)
  summary    text,                                   -- one-line overview for headers
  status     text not null default 'building'
               check (status in ('building', 'ready', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.clarity_company_wiki enable row level security;

create trigger clarity_company_wiki_set_updated_at
  before update on public.clarity_company_wiki
  for each row execute function public.set_updated_at();

create policy clarity_company_wiki_select on public.clarity_company_wiki
  for select to authenticated
  using ( (select private.company_profile_in_scope(company_profile_id)) );
-- No client write policy: the enrich/rebuild workers (service role) own wiki state.
