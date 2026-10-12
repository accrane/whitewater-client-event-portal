-- Cards a coordinator has switched off on this event's client portal page
-- (the "Client Card" list on the admin event page). Keys come from
-- PORTAL_CARDS in src/lib/portal-cards.ts; empty means every card shows.

alter table events
  add column portal_hidden_cards text[] not null default '{}';
