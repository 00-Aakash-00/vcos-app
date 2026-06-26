-- =============================================================
-- company_profiles: when the DD site crawler last attempted this company's website.
-- Stamped by ingestCompanySite after any crawl attempt (even one that yields no
-- pages), so the cron backstop (ingestPendingSites) crawls each site at most once
-- and an unreachable / zero-page site is never re-crawled tick after tick. Nullable;
-- null means "not yet attempted".
-- =============================================================

alter table public.company_profiles add column if not exists site_crawled_at timestamptz;
