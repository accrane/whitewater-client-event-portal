-- Companies page: manual merges and email-domain matching (Austin,
-- 2026-12-16). Builds on 20261208100000_company_directory_ghl, which groups
-- GHL inquiries into companies by a normalized company name.
--
-- 1. Merges. A manager can merge a GoHighLevel-only company into another
--    company ("BofA" into Bank of America). company_merges maps the merged
--    name key to the target's key, so that name, and every future inquiry
--    typed the same way, lands under the target. Deleting the row undoes it.
--
-- 2. Email domain. An inquiry with no company name joins the company most
--    people at its email domain belong to (GHL inquiries plus Salesforce
--    contacts), but only when more than half of them agree, so a shared
--    domain (an event planner booking for several clients) matches nothing.
--    Personal mail domains and the Whitewater Center's own never match.
--    Inquiries that do have a name keep it; a company page lists other
--    companies at the same domain as merge suggestions instead.

create table company_merges (
  from_key text primary key,
  into_key text not null check (into_key <> from_key),
  merged_by text,
  created_at timestamptz not null default now()
);

alter table company_merges enable row level security;

-- The business part of an email address, or null for personal mail and the
-- Whitewater Center's own domains (staff entering phone inquiries).
create or replace function business_email_domain(email text)
returns text
language sql
immutable
parallel safe
as $$
  select case
    when d is null or d !~ '^[a-z0-9.-]+\.[a-z]{2,}$' then null
    when d in (
      'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'rocketmail.com',
      'hotmail.com', 'outlook.com', 'live.com', 'msn.com', 'aol.com',
      'icloud.com', 'me.com', 'mac.com', 'protonmail.com', 'proton.me',
      'gmx.com', 'mail.com', 'zoho.com', 'yandex.com', 'hey.com',
      'comcast.net', 'att.net', 'sbcglobal.net', 'bellsouth.net',
      'verizon.net', 'charter.net', 'spectrum.net', 'windstream.net',
      'cox.net', 'earthlink.net', 'frontier.com', 'carolina.rr.com',
      'whitewater.org', 'usnwc.org'
    ) then null
    else d
  end
  from (
    select lower(substring(trim(coalesce(email, '')) from '@([^@\s]+)$')) as d
  ) parts
$$;

drop view company_directory;
drop view company_ghl_inquiries;

-- One row per portal event made from a GHL inquiry, with the company it
-- belongs to (name_key). entered_key is the key of the name as typed (null
-- when left blank); matched_by says how name_key was found: 'name',
-- 'merge' (the typed name was merged into another company) or 'domain'.
create view company_ghl_inquiries
  with (security_invoker = true) as
  with base as (
    select
      e.id as event_id,
      company_name_key(e.ghl_snapshot ->> 'companyName') as entered_key,
      nullif(trim(e.ghl_snapshot ->> 'companyName'), '') as company_name,
      nullif(trim(e.ghl_snapshot ->> 'eventName'), '') as event_name,
      case
        when e.ghl_snapshot ->> 'eventDate' ~ '^\d{4}-\d{2}-\d{2}'
          then left(e.ghl_snapshot ->> 'eventDate', 10)::date
      end as event_date,
      e.ghl_contact_id,
      nullif(trim(e.ghl_snapshot -> 'contact' ->> 'name'), '') as contact_name,
      nullif(trim(e.ghl_snapshot -> 'contact' ->> 'email'), '') as contact_email,
      business_email_domain(e.ghl_snapshot -> 'contact' ->> 'email') as email_domain,
      nullif(trim(e.ghl_snapshot -> 'planner' ->> 'name'), '') as coordinator_name,
      exists (
        select 1 from event_contracts c
        where c.event_id = e.id and c.status = 'completed'
      ) as booked,
      e.created_at
    from events e
    where e.ghl_opportunity_id is not null
  ),
  named as (
    select b.*, coalesce(m.into_key, b.entered_key) as merged_key
    from base b
    left join company_merges m on m.from_key = b.entered_key
  ),
  -- Only domains some nameless inquiry needs, so the Salesforce contacts
  -- aren't scanned for nothing.
  wanted as (
    select distinct email_domain from named
    where merged_key is null and email_domain is not null
  ),
  votes as (
    select n.email_domain, n.merged_key as key
    from named n
    where n.merged_key is not null
      and n.email_domain in (select email_domain from wanted)
    union all
    select business_email_domain(c.email),
      coalesce(m.into_key, company_name_key(a.name))
    from sf_contacts c
    join sf_accounts a on a.sf_id = c.account_id
    left join company_merges m on m.from_key = company_name_key(a.name)
    where business_email_domain(c.email) in (select email_domain from wanted)
      and company_name_key(a.name) is not null
  ),
  domain_key as (
    select email_domain, key
    from (
      select
        email_domain,
        key,
        count(*) as n,
        sum(count(*)) over (partition by email_domain) as total,
        row_number() over (
          partition by email_domain order by count(*) desc, key
        ) as rank
      from votes
      group by email_domain, key
    ) tally
    where rank = 1 and n * 2 > total
  )
  select
    n.event_id,
    coalesce(n.merged_key, d.key) as name_key,
    n.entered_key,
    case
      when n.merged_key is null then 'domain'
      when n.merged_key <> n.entered_key then 'merge'
      else 'name'
    end as matched_by,
    n.company_name,
    n.event_name,
    n.event_date,
    n.ghl_contact_id,
    n.contact_name,
    n.contact_email,
    n.email_domain,
    n.coordinator_name,
    n.booked,
    n.created_at
  from named n
  left join domain_key d
    on n.merged_key is null and d.email_domain = n.email_domain
  where coalesce(n.merged_key, d.key) is not null;

-- People per company per business email domain: GHL inquirers plus
-- Salesforce contacts. The company page uses it to suggest merges.
create view company_email_domains
  with (security_invoker = true) as
  select name_key, email_domain, count(*) as people
  from (
    select name_key, email_domain
    from company_ghl_inquiries
    where email_domain is not null
    union all
    select coalesce(m.into_key, company_name_key(a.name)),
      business_email_domain(c.email)
    from sf_contacts c
    join sf_accounts a on a.sf_id = c.account_id
    left join company_merges m on m.from_key = company_name_key(a.name)
    where business_email_domain(c.email) is not null
      and company_name_key(a.name) is not null
  ) people
  group by name_key, email_domain;

-- Unchanged from 20261208100000 except the GHL company's name: the most
-- recent name typed as the company's own (not a merged-in alias), else the
-- most recent name at all.
create view company_directory
  with (security_invoker = true) as
  with ghl as (
    select
      name_key,
      (array_agg(company_name order by (entered_key = name_key) desc nulls last,
        created_at desc) filter (where company_name is not null))[1] as name,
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
