# Lessons

Patterns captured after corrections. Per `AGENTS.md` › Self-Improvement Loop. Review at session start.

## Supabase RLS multi-tenancy (funds)

- **A member-SELECT policy returns co-members' rows too.** `fund_members` SELECT is
  `fund_id in (select private.user_fund_ids())`, so any member can read *all* rows of
  funds they belong to. A "my funds / my role" query MUST filter `.eq("user_id", uid)`
  explicitly — otherwise it returns other members and you pick the wrong role.
  (Surfaced as: an invited viewer rendering the admin settings view.)
- **`ON DELETE CASCADE` fires child row triggers.** Deleting a `funds` row cascades to
  `fund_members`, firing the per-row `guard_last_admin` BEFORE DELETE trigger, which then
  aborts the delete (it sees the fund's last admin being removed). A sole admin could
  never delete their own fund. Fix: in the guard, allow the delete when the parent fund
  no longer exists (`not exists (select 1 from funds where id = old.fund_id)`) — that
  uniquely identifies a fund-delete cascade vs. a direct leave/remove.
- **Anti-recursion = SECURITY DEFINER helpers in a `private` schema, never `FORCE` RLS.**
  Plain `ENABLE` (not `FORCE`) RLS lets the `postgres`-owned definer functions bypass RLS,
  which is exactly what keeps `fund_members` policies from recursing. Grant `USAGE` on the
  `private` schema to `authenticated` so policies can call the helpers; do NOT revoke their
  EXECUTE from `authenticated`.
