-- Indexes from the 2026-12-17 performance audit (P8 and the "events has no
-- created_at index" note). Indexes only: no table, view or data changes,
-- and the app works the same with or without them, just slower without.
--
-- Companies views (20261216100000_company_merges_and_domains.sql):
-- company_ghl_inquiries matches nameless inquiries to a company by email
-- domain, filtering Salesforce contacts on business_email_domain(email)
-- and joining them to their accounts; company_email_domains and
-- sf_company_directory join or group contacts by account; the company page
-- lists the names merged into a company by into_key.

-- Contacts at a business email domain (the domain vote and the company
-- page's merge suggestions). business_email_domain is immutable, so it can
-- be indexed; personal and Whitewater domains come out null and are left
-- out of the index.
create index if not exists sf_contacts_business_domain_idx
  on sf_contacts (business_email_domain(email))
  where business_email_domain(email) is not null;

-- Contacts per account (sf_company_directory's contact count and the
-- contacts-to-accounts joins in the company views).
create index if not exists sf_contacts_account_idx
  on sf_contacts (account_id)
  where account_id is not null;

-- Accounts by company name key (the name-key joins between Salesforce
-- accounts, merges and GHL inquiries).
create index if not exists sf_accounts_name_key_idx
  on sf_accounts (company_name_key(name));

-- Names merged into a company (company page, and un-merging).
create index if not exists company_merges_into_key_idx
  on company_merges (into_key);

-- Newest events first (the Room Calendar's linkable-events list, the
-- Events list's default order).
create index if not exists events_created_at_idx
  on events (created_at desc);
