-- Coordinator Steps ticked by hand. The steps tab works each step out from
-- the event's own data (rooms, contracts, GHL stage, snippets sent); a row
-- here finishes a step the portal can't see for itself: a call, a message
-- sent from GHL, or a step that doesn't apply ("na"). One row per event and
-- step; removing the tick deletes the row. Step keys and rules live in
-- src/lib/admin/coordinator-steps.ts.

create table event_step_marks (
  event_id uuid not null references events (id) on delete cascade,
  step_key text not null,
  status text not null check (status in ('done', 'na')),
  -- Portal login email of whoever ticked it.
  marked_by text,
  marked_at timestamptz not null default now(),
  primary key (event_id, step_key)
);

alter table event_step_marks enable row level security;
