-- =============================================================
-- Clarity data room: promote a deal's email attachments into it on move-to-diligence.
--
-- Until now the emailed pitch deck was a second-class citizen. rebuildCompanyWiki
-- compiles prose from clarity_documents summaries; from the email it read only
-- FILENAMES, so the deck's parsed markdown (the richest content in a seed deal)
-- never reached the model. Worse, sweepStaleWikis seeds candidates from recently
-- enriched clarity_documents, so a diligence deal whose only artifact was an emailed
-- deck had zero such rows and never got a wiki at all.
--
-- The fix is to materialise each attachment as a real clarity_documents row. Three
-- columns make that safe:
--
-- `bucket` — the bytes STAY in inbound-attachments; the promoted row is a pointer,
-- not a copy. Mirrors pulse_update_files.bucket (migration 20260612130000) exactly.
-- Storage reads must therefore go through doc.bucket, and deletes must only remove
-- the object when it is ours, so clearing a data-room row never destroys the email.
--
-- `source_attachment_id` — the idempotency key, and it makes provenance queryable.
-- ON DELETE CASCADE, not SET NULL: a null would drop the row out of the partial
-- unique index below and re-open re-promotion of a file whose original is gone.
--
-- `attachments_promoted_at` — bounds the cron backstop, the same way site_crawled_at
-- bounds the site crawler, so it does not rescan every diligence deal each tick.
--
-- Note clarity_documents.source already allows 'email' (migration 20260604120000)
-- and nothing has ever written it. The schema reserved the slot; this fills it.
-- =============================================================

alter table public.clarity_documents
  add column if not exists bucket text not null default 'clarity-documents',
  add column if not exists source_attachment_id uuid
    references public.inbound_attachments (id) on delete cascade;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'clarity_documents_bucket_check'
  ) then
    alter table public.clarity_documents
      add constraint clarity_documents_bucket_check
      check (bucket in ('clarity-documents', 'inbound-attachments'));
  end if;
end $$;

-- One promoted row per (investment, attachment). Promotion pre-reads for
-- idempotency, but the after() hook and the cron backstop can fire concurrently,
-- so the DB has the final say and the duplicate insert fails harmlessly (23505).
create unique index if not exists clarity_documents_source_attachment_uniq
  on public.clarity_documents (company_profile_id, source_attachment_id)
  where source_attachment_id is not null;

comment on column public.clarity_documents.bucket is
  'Storage bucket holding the bytes. Promoted email attachments point at inbound-attachments and must never have their object deleted from here.';
comment on column public.clarity_documents.source_attachment_id is
  'The inbound_attachments row this document was promoted from. Null for real uploads and links.';

alter table public.company_profiles
  add column if not exists attachments_promoted_at timestamptz;

comment on column public.company_profiles.attachments_promoted_at is
  'When this deal''s email attachments were last promoted into its data room. Bounds the cron backstop; null means never attempted.';
