-- The event's planned menu, built by the coordinator on the admin event page
-- before any contract exists: meals with a time, each holding the catering
-- items toggled on from the PandaDoc catalog. Shape and rules live in
-- src/lib/meal-plan.ts; the client portal shows it without prices.

alter table events
  add column meal_plan jsonb not null default '[]'::jsonb;
