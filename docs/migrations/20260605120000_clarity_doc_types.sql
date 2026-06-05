-- =============================================================
-- 0014 clarity_documents doc_type + structured
-- Multi-format data-room ingestion. `doc_type` is the auto-detected document
-- classification (pitch_deck / cap_table / financials / legal / customers /
-- market_research / product / team / other) that drives the parse instruction and
-- the agents' per-type comprehension guidance. Deliberately NULLABLE with NO CHECK:
-- the enum is validated in TypeScript (src/lib/clarity/documents/doc-types.ts), so
-- adding a new type later needs no migration. `structured` holds the exact per-sheet
-- cell data for tabular files (xlsx/csv) extracted in E2B. Service-role written;
-- ADD COLUMN does not touch the existing RLS policies.
-- =============================================================

alter table public.clarity_documents add column if not exists doc_type text;
alter table public.clarity_documents add column if not exists structured jsonb;
