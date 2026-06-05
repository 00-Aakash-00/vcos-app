-- =============================================================
-- 0013 generated_documents
-- VC documents the agent generates (Investment Memo, MOU/LOI as docx, valuation
-- model as xlsx). content jsonb holds the structured content so feedback edits the
-- JSON and re-renders (structure preserved). Files live in the clarity-documents
-- bucket under .../generated/. Service-role written (the generate action), client
-- SELECT via the same company_profile scope helper.
-- =============================================================

create table public.generated_documents (
  id                 uuid primary key default gen_random_uuid(),
  company_profile_id uuid not null references public.company_profiles (id) on delete cascade,
  kind               text not null
                       check (kind in ('memo', 'mou', 'loi', 'valuation_model', 'other')),
  title              text,
  storage_path       text,
  content            jsonb not null default '{}'::jsonb,  -- structured content for re-render / iteration
  format             text not null default 'docx' check (format in ('docx', 'pdf', 'xlsx')),
  version            int not null default 1,
  status             text not null default 'generating'
                       check (status in ('generating', 'ready', 'failed')),
  error              text,
  created_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index generated_documents_profile_idx on public.generated_documents (company_profile_id);

alter table public.generated_documents enable row level security;

create trigger generated_documents_set_updated_at
  before update on public.generated_documents
  for each row execute function public.set_updated_at();

create policy generated_documents_select on public.generated_documents
  for select to authenticated
  using ( (select private.company_profile_in_scope(company_profile_id)) );
-- No client write policy: generated + written by the docgen server action (service role).
