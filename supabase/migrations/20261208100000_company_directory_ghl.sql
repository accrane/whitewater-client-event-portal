-- Companies page: GoHighLevel inquiries join the Salesforce archive (plan D3).
--
-- Every portal event made from a GHL inquiry carries the inquiry's company
-- (ghl_snapshot.companyName, written by the event sync). Inquiries are
-- grouped into companies by a normalized name key, so several people from
-- the same company land under one company (Stephen's Bank of America case)
-- and an inquiry from a company already in the Salesforce archive lands under
-- that Salesforce company instead of making a second one.
--
-- company_name_key mirrors companyNameKey in src/lib/admin/company-name.ts
-- (tested in tests/admin/company-name.test.mjs); change both together.

create or replace function company_name_key(name text)
returns text
language sql
immutable
parallel safe
as $$
  select nullif(
    trim(
      regexp_replace(
        regexp_replace(
          regexp_replace(
            regexp_replace(
              regexp_replace(
                regexp_replace(lower(coalesce(name, '')), '&', ' and ', 'g'),
                '[.''’]', '', 'g'
              ),
              '[^a-z0-9]+', ' ', 'g'
            ),
            '^\s*the\s+', ''
          ),
          '(\s+(and\s+)?(inc|incorporated|llc|ltd|limited|corp|corporation|co|company|plc|lp|llp|pc|pllc))+\s*$', ''
        ),
        '\s+', ' ', 'g'
      )
    ),
    ''
  )
$$;

-- One row per portal event made from a GHL inquiry, with its company key.
-- Booked = the event has a signed contract.
create view company_ghl_inquiries
  with (security_invoker = true) as
  select
    e.id as event_id,
    company_name_key(e.ghl_snapshot ->> 'companyName') as name_key,
    nullif(trim(e.ghl_snapshot ->> 'companyName'), '') as company_name,
    nullif(trim(e.ghl_snapshot ->> 'eventName'), '') as event_name,
    case
      when e.ghl_snapshot ->> 'eventDate' ~ '^\d{4}-\d{2}-\d{2}'
        then left(e.ghl_snapshot ->> 'eventDate', 10)::date
    end as event_date,
    e.ghl_contact_id,
    nullif(trim(e.ghl_snapshot -> 'contact' ->> 'name'), '') as contact_name,
    nullif(trim(e.ghl_snapshot -> 'contact' ->> 'email'), '') as contact_email,
    nullif(trim(e.ghl_snapshot -> 'planner' ->> 'name'), '') as coordinator_name,
    exists (
      select 1 from event_contracts c
      where c.event_id = e.id and c.status = 'completed'
    ) as booked,
    e.created_at
  from events e
  where e.ghl_opportunity_id is not null
    and company_name_key(e.ghl_snapshot ->> 'companyName') is not null;

-- The Companies list: every Salesforce account (with any GHL inquiries that
-- match it added to its counts) plus every GHL-only company. id is the
-- Salesforce id, or 'ghl:' || name_key for a GHL-only company.
create view company_directory
  with (security_invoker = true) as
  with ghl as (
    select
      name_key,
      (array_agg(company_name order by created_at desc))[1] as name,
      count(*) as inquiry_count,
      count(distinct ghl_contact_id) as contact_count,
      count(*) filter (where booked) as booked_count,
      count(*) filter (where booked and event_date >= current_date)
        as upcoming_booked_count,
      max(event_date) filter (where booked and event_date < current_date)
        as last_event_date,
      min(event_date) filter (where booked and event_date >= current_date)
        as next_event_date,
      max(created_at) as latest_inquiry_at
    from company_ghl_inquiries
    group by name_key
  ),
  sf as (
    select d.*, company_name_key(d.name) as name_key
    from sf_company_directory d
  )
  select
    'salesforce'::text as source,
    sf.sf_id as id,
    sf.name,
    sf.type,
    sf.owner_name,
    sf.billing_city,
    sf.billing_state,
    sf.contact_count + coalesce(ghl.contact_count, 0) as contact_count,
    sf.won_count + coalesce(ghl.booked_count, 0) as won_count,
    sf.upcoming_booked_count + coalesce(ghl.upcoming_booked_count, 0)
      as upcoming_booked_count,
    greatest(sf.last_event_date, ghl.last_event_date) as last_event_date,
    least(sf.next_event_date, ghl.next_event_date) as next_event_date,
    sf.has_name_dupes,
    coalesce(ghl.inquiry_count, 0) as ghl_inquiry_count,
    ghl.latest_inquiry_at,
    sf.name_key
  from sf
  left join ghl on ghl.name_key = sf.name_key
  union all
  select
    'ghl'::text,
    'ghl:' || ghl.name_key,
    ghl.name,
    null::text,
    null::text,
    null::text,
    null::text,
    ghl.contact_count,
    ghl.booked_count,
    ghl.upcoming_booked_count,
    ghl.last_event_date,
    ghl.next_event_date,
    false,
    ghl.inquiry_count,
    ghl.latest_inquiry_at,
    ghl.name_key
  from ghl
  where not exists (select 1 from sf where sf.name_key = ghl.name_key);
