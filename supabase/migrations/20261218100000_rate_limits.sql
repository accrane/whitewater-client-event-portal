-- Sign-in and password-reset throttling (portal audit 2026-12-17, S4/S5),
-- plus the S13 permission fix.
--
-- Sign-in runs on the server, so Supabase only ever sees Vercel's addresses
-- and its own limits can't tell one attacker from another. The app counts
-- attempts itself instead, per email and per client IP, in fixed windows.
-- Vercel runs many short-lived server instances, so the count has to live
-- here rather than in memory. src/lib/security/rate-limit.ts calls these
-- functions with the service-role key; until this migration is applied it
-- lets every attempt through (with a server warning), so deploying the code
-- first locks nobody out.

-- One row per counter. bucket is a name plus a SHA-256 of the email or IP
-- (e.g. "login:email:<hash>"), so no address is stored in plain text.
create table rate_limit_counters (
  bucket text primary key,
  window_start timestamptz not null default now(),
  hits integer not null default 0 check (hits >= 0)
);

create index rate_limit_counters_window_start_idx
  on rate_limit_counters (window_start);

alter table rate_limit_counters enable row level security;

-- Counts one attempt against each bucket (p_increment) or just reads the
-- current counts (p_increment = false), and returns, per bucket, the hits in
-- the current window and when that window started. A bucket whose window is
-- older than p_window_seconds starts over at this attempt. The insert's
-- ON CONFLICT makes concurrent attempts on the same bucket count correctly.
-- Buckets never seen before are absent from a read (zero hits).
create or replace function rate_limit_hit(
  p_buckets text[],
  p_window_seconds integer,
  p_increment boolean default true
)
returns table (bucket text, hits integer, window_start timestamptz)
language plpgsql
volatile
set search_path = public
as $$
#variable_conflict use_column
declare
  v_cutoff timestamptz :=
    now() - make_interval(secs => greatest(coalesce(p_window_seconds, 1), 1));
begin
  if not p_increment then
    return query
      select
        c.bucket,
        case when c.window_start <= v_cutoff then 0 else c.hits end,
        c.window_start
      from rate_limit_counters c
      where c.bucket = any(p_buckets);
    return;
  end if;

  -- An occasional sweep keeps the table to roughly a day of counters.
  if random() < 0.02 then
    delete from rate_limit_counters c
      where c.window_start < now() - interval '1 day';
  end if;

  return query
    with counted as (
      insert into rate_limit_counters as c (bucket, window_start, hits)
      select distinct u.b, now(), 1
      from unnest(p_buckets) as u(b)
      where u.b is not null and u.b <> ''
      on conflict (bucket) do update
        set
          hits = case
            when c.window_start <= v_cutoff then 1
            else c.hits + 1
          end,
          window_start = case
            when c.window_start <= v_cutoff then now()
            else c.window_start
          end
      returning c.bucket, c.hits, c.window_start
    )
    select counted.bucket, counted.hits, counted.window_start from counted;
end;
$$;

-- Forgets the given counters, e.g. an email's failed sign-ins once that
-- person signs in successfully.
create or replace function rate_limit_clear(p_buckets text[])
returns void
language sql
volatile
set search_path = public
as $$
  delete from rate_limit_counters where bucket = any(p_buckets);
$$;

-- Service role only, like every other table and function here.
revoke all on table rate_limit_counters from anon, authenticated;

revoke execute on function rate_limit_hit(text[], integer, boolean)
  from public, anon, authenticated;
grant execute on function rate_limit_hit(text[], integer, boolean)
  to service_role;

revoke execute on function rate_limit_clear(text[])
  from public, anon, authenticated;
grant execute on function rate_limit_clear(text[])
  to service_role;

-- S13: 20260831150000 revoked this from anon and authenticated, but Postgres
-- also grants EXECUTE to PUBLIC by default. It runs with the caller's rights
-- (and RLS hides the staging tables), so nothing leaked; close it anyway.
revoke execute on function sf_booked_business_report(date, date)
  from public;
grant execute on function sf_booked_business_report(date, date)
  to service_role;
