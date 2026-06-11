-- Message-level idempotency for the inbound webhook.
--
-- inbound_events(svix_id) alone is not sufficient: the webhook rolls its event
-- marker back on any processing error, so a Svix retry that races a message
-- insert which actually committed (e.g. a network timeout after commit) could
-- insert a second inbound_messages row for the same delivery. A partial unique
-- index turns the loser into a 23505 the route treats as "already received".
-- Partial because non-email intakes (manual / website / api) have no svix_id.
create unique index if not exists inbound_messages_svix_id_uniq
  on public.inbound_messages (svix_id)
  where svix_id is not null;
