-- Calendar dates: festivals, blackout dates and other big days on the
-- Events Calendar that aren't client events (Tuck Fest 4/24–4/26: don't
-- book groups). Coordinators used to add these to Salesforce as fake events;
-- here they're their own thing, added from the Events Calendar with no
-- opportunity behind them.
--
-- kind: 'blackout' = don't book groups these days; 'notice' = a heads-up
-- (a busy day, a big event on site) that doesn't stop a booking.
-- Dates are venue (Charlotte) calendar days, end_date inclusive.

create table calendar_dates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  kind text not null default 'blackout' check (kind in ('blackout', 'notice')),
  start_date date not null,
  end_date date not null,
  notes text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create index calendar_dates_range_idx on calendar_dates (start_date, end_date);

-- Read and written by the server only (service role), like the other admin
-- tables.
alter table calendar_dates enable row level security;
