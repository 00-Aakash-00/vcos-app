-- =============================================================
-- 0010 one company_profile per inbound message (idempotency at the DB layer)
-- The extraction pipeline guards against re-extracting a message with an
-- application-level SELECT-then-INSERT, but that check is not atomic: two
-- overlapping cron ticks (Vercel cron runs every minute and invocations can
-- overlap), or a cron tick racing the inline intake path, can both pass the
-- existence check and insert a profile for the same message -> duplicate deal
-- cards in Flow + wasted Groq/Exa/Tavily spend. Enforce uniqueness in the DB so
-- the loser of the race gets a 23505 (handled in extractCompanyProfile) instead.
--
-- Partial (message_id IS NOT NULL): every email/manual/api/website intake yields
-- a message today, but the column is nullable, so the partial predicate keeps the
-- constraint scoped to message-backed profiles and never indexes nulls.
-- =============================================================

create unique index if not exists company_profiles_message_id_uniq
  on public.company_profiles (message_id)
  where message_id is not null;
