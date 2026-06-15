-- =============================================================
-- Fix qc_statement_lines: a statement line belongs to its LP, and two
-- UNMATCHED lines (lp_id null) for the same field are legitimate.
--
-- The original (document_id, lp_id, field, label_raw) unique index used
-- NULLS NOT DISTINCT, and lp_id was ON DELETE SET NULL. Deleting a fund
-- cascade-nulled every matched line's lp_id at once, collapsing
-- (doc, lp_A, "contributions", null) and (doc, lp_B, "contributions", null)
-- into the same (doc, null, "contributions", null) key and tripping the
-- unique constraint, so the delete failed. It also blocked two genuinely
-- unmatched accounts that report the same field.
--
-- Fix: lp_id ON DELETE CASCADE (the line goes with its LP; the document
-- cascade still covers fund deletes), and the index as NULLS DISTINCT so
-- unmatched lines never collide. Matched lines (non-null lp_id) still dedupe
-- on re-extraction.
-- =============================================================

alter table public.qc_statement_lines
  drop constraint qc_statement_lines_lp_id_fkey;
alter table public.qc_statement_lines
  add constraint qc_statement_lines_lp_id_fkey
    foreign key (lp_id) references public.qc_lps (id) on delete cascade;

drop index if exists public.qc_statement_lines_uniq;
create unique index qc_statement_lines_uniq
  on public.qc_statement_lines (document_id, lp_id, field, label_raw) nulls distinct;
