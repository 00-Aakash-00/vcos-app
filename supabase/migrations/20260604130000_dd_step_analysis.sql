-- =============================================================
-- 0012 dd_run_steps.analysis
-- Store each workstream subagent's full deep analysis (Markdown) so the report can
-- render the detailed body, not just the short summary. Service-role written.
-- =============================================================

alter table public.dd_run_steps add column if not exists analysis text;
