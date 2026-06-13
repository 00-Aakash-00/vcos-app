-- =============================================================
-- 0025 Quarter Close storage — private bucket for fund documents
-- (LPA, side letters, admin statements, prior letters). Service role
-- uploads, signed URLs download (the pulse-updates doctrine).
-- =============================================================

insert into storage.buckets (id, name, public)
values ('quarter-docs', 'quarter-docs', false)
on conflict (id) do nothing;
