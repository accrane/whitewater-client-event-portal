// How company names are matched on the Companies page: two names with the
// same key are the same company. Case, punctuation, "&" vs "and", a leading
// "The" and trailing legal words (Inc, LLC, Corp, Co, …) don't matter, so
// "Bank of America", "Bank of America Corp." and "bank of america, inc"
// share a key. Abbreviations ("BofA") don't match.
//
// The database does the matching (company_name_key in migration
// 20261208100000_company_directory_ghl.sql); this is the same rule in
// TypeScript so it can be tested. Change both together.
//
// Import-free (tests/admin/company-name.test.mjs).

const LEGAL_SUFFIXES =
  /(\s+(and\s+)?(inc|incorporated|llc|ltd|limited|corp|corporation|co|company|plc|lp|llp|pc|pllc))+\s*$/;

export function companyNameKey(name: string | null | undefined): string | null {
  const key = (name ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[.'’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/^\s*the\s+/, "")
    .replace(LEGAL_SUFFIXES, "")
    .replace(/\s+/g, " ")
    .trim();
  return key || null;
}

// The Companies page's id for a company that only exists through GHL
// inquiries (Salesforce companies use their Salesforce id).
export const GHL_COMPANY_ID_PREFIX = "ghl:";

export function ghlCompanyKeyFromId(id: string): string | null {
  return id.startsWith(GHL_COMPANY_ID_PREFIX)
    ? id.slice(GHL_COMPANY_ID_PREFIX.length) || null
    : null;
}
