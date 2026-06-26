-- =============================================================
-- Clarity data room: dedup link entries by (investment, source_url)
-- Site ingestion (ingestCompanySite) can fire from two places at once: the
-- startDdRun after() hook and the cron backstop (ingestPendingSites). Their
-- in-memory dedup query races the in-flight crawl, so without a DB guard the same
-- crawled page could be inserted twice. This partial unique index makes the second
-- insert fail harmlessly (the ingester ignores the row, never throws) and also
-- prevents a user from adding the same link URL to one investment twice.
--
-- Partial (WHERE source_url IS NOT NULL): file uploads and email attachments keep
-- source_url NULL and are unaffected (NULLs are distinct under a normal unique
-- index anyway; the partial predicate keeps the index small and intent explicit).
-- =============================================================

create unique index if not exists clarity_documents_profile_source_url_uniq
  on public.clarity_documents (company_profile_id, source_url)
  where source_url is not null;
