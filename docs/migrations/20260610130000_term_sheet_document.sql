-- Terms Studio owns its document lifecycle for standalone sheets.
-- clarity_documents requires company_profile_id (its whole RLS/enrich/wiki
-- machinery is profile-keyed), so a cold-uploaded term sheet cannot ride it.
-- Instead the sheet row itself carries the stored file + parsed markdown:
--   upload    -> storage_path + parse_job_id, cron polls LlamaParse -> markdown
--   paste     -> document_markdown directly
--   data_room -> clarity_document_id (markdown read from the linked doc)
alter table public.term_sheets
  add column storage_path      text,
  add column parse_job_id      text,
  add column document_markdown text;

-- The cron's "still parsing" sweep.
create index term_sheets_parsing_idx on public.term_sheets (parse_job_id)
  where parse_job_id is not null and document_markdown is null;
