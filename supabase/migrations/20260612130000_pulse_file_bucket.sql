-- =============================================================
-- 0018 pulse_update_files: bucket + intake idempotency
-- Email-attachment bytes STAY in the inbound-attachments bucket where the
-- webhook put them; Pulse tracks its parse state in pulse_update_files rows
-- that point there (manual uploads land in pulse-updates). The unique pair
-- turns intake re-runs and duplicate uploads into 23505 no-ops.
-- =============================================================

alter table public.pulse_update_files
  add column bucket text not null default 'pulse-updates'
    check (bucket in ('pulse-updates', 'inbound-attachments'));

create unique index pulse_update_files_update_fp_uniq
  on public.pulse_update_files (update_id, content_fingerprint);
