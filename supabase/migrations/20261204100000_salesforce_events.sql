-- Booked Salesforce events brought into the portal (plan E1, 2026-12-04).
-- An imported event has inquiry_source 'salesforce', no GHL opportunity or
-- contact yet, and the Salesforce opportunity id it came from, which keeps
-- re-running the import from creating it twice. Its Salesforce details
-- (owner, venue, rental times, PandaDoc documents) live in
-- ghl_snapshot.salesforce.

alter table events
  add column sf_opportunity_id text;

create unique index events_sf_opportunity_id_key
  on events (sf_opportunity_id)
  where sf_opportunity_id is not null;

alter table events
  drop constraint events_inquiry_source_check;

alter table events
  add constraint events_inquiry_source_check
  check (inquiry_source in ('form', 'phone', 'salesforce'));

alter type integration_direction add value if not exists 'SALESFORCE_TO_PORTAL';
