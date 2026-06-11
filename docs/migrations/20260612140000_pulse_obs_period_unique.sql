-- =============================================================
-- 0019 pulse_observations: one row per (update, metric, period)
-- A KPI spreadsheet or backfill update carries a SERIES — several months of
-- the same metric in one update. The uniqueness moves from (update, metric)
-- to (update, metric, as_of) so each period votes and ledgers independently;
-- NULLS NOT DISTINCT keeps period-less mentions to one row per metric.
-- =============================================================

alter table public.pulse_observations
  drop constraint pulse_observations_update_metric_uniq;

create unique index pulse_observations_update_metric_asof_uniq
  on public.pulse_observations (update_id, metric_key, as_of)
  nulls not distinct;
