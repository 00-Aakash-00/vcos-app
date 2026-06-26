-- =============================================================
-- Clarity data room: preserve a link's original URL
-- A data-room entry added by URL (addClarityDocumentFromUrl) was stored with its
-- original URL discarded -- only the extracted text + a title-derived filename
-- survived, so a link was indistinguishable from an uploaded file and could not be
-- opened or cited anywhere (data room, company wiki, DD memo). This column keeps the
-- pasted URL so links are first-class: rendered as links in the data room, listed in
-- the wiki's Sources section, and citable (clickable) by the DD subagents.
--
-- Nullable + additive: null for file uploads and email attachments; set only for
-- entries added by URL (web pages and hosted files). The `source` column stays
-- 'upload' for those (delete/preview behave identically); "has an external URL" is an
-- orthogonal fact, modeled by this column rather than a new `source` enum value.
-- No index: per-investment document sets are tiny and nothing filters on this column.
-- =============================================================

alter table public.clarity_documents add column if not exists source_url text;

comment on column public.clarity_documents.source_url is
  'Original external URL for entries added by URL (web page or hosted file); null for uploads/email.';
