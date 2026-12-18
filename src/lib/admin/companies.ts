import "server-only";

import {
  loadDomainMatches,
  loadMergedNames,
  type DomainMatch,
  type MergedName,
} from "@/lib/admin/company-merges";
import { ghlCompanyKeyFromId } from "@/lib/admin/company-name";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

// Data access for the Companies directory (/admin/companies): the Salesforce
// archive of pre-GHL booking history plus every company that has sent an
// inquiry through GoHighLevel (docs/developer-notes.md §2). Rows come from
// the company_directory view: Salesforce accounts with live stats from
// sf_opportunities (not the frozen Salesforce roll-ups), GHL inquiries
// matched to them by company name, and GHL-only companies. All reads go
// through the service role; pages guard with a signed-in portal user.

export type CompanyDirectoryRow =
  Database["public"]["Views"]["company_directory"]["Row"];
export type CompanySource = CompanyDirectoryRow["source"];
export type GhlInquiryRow =
  Database["public"]["Views"]["company_ghl_inquiries"]["Row"];
type SfDirectoryRow = Database["public"]["Views"]["sf_company_directory"]["Row"];
export type SfAccountRow = Database["public"]["Tables"]["sf_accounts"]["Row"];
export type SfContactRow = Database["public"]["Tables"]["sf_contacts"]["Row"];
export type SfOpportunityRow =
  Database["public"]["Tables"]["sf_opportunities"]["Row"];
export type SfPandaDocDocumentRow = Pick<
  Database["public"]["Tables"]["sf_pandadoc_documents"]["Row"],
  | "sf_id"
  | "name"
  | "opportunity_id"
  | "pandadoc_uuid"
  | "status"
  | "template_name"
  | "total"
  | "sf_created_at"
>;

export const COMPANY_SORTS = [
  "recent",
  "inquiry",
  "name",
  "type",
  "bookings",
  "contacts",
  "upcoming",
  "next",
] as const;
export type CompanySort = (typeof COMPANY_SORTS)[number];
export type CompanySortDir = "asc" | "desc";

// View column + the direction a fresh click on that column starts with:
// text ascends, counts and event dates lead with the biggest/most recent.
const SORT_COLUMNS: Record<
  CompanySort,
  { column: string; defaultDir: CompanySortDir }
> = {
  recent: { column: "last_event_date", defaultDir: "desc" },
  inquiry: { column: "latest_inquiry_at", defaultDir: "desc" },
  name: { column: "name", defaultDir: "asc" },
  type: { column: "type", defaultDir: "asc" },
  bookings: { column: "won_count", defaultDir: "desc" },
  contacts: { column: "contact_count", defaultDir: "desc" },
  upcoming: { column: "upcoming_booked_count", defaultDir: "desc" },
  next: { column: "next_event_date", defaultDir: "asc" },
};

export function defaultSortDir(sort: CompanySort): CompanySortDir {
  return SORT_COLUMNS[sort].defaultDir;
}

const PAGE_SIZE = 25;

// Escape ilike wildcards so user input matches literally.
function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, (char) => `\\${char}`);
}

export type CompanyListFilters = {
  search?: string;
  type?: string;
  source?: CompanySource;
  bookedOnly?: boolean;
  sort?: CompanySort;
  dir?: CompanySortDir;
  page?: number;
};

export type CompanyListPage = {
  companies: CompanyDirectoryRow[];
  page: number;
  pageCount: number;
  totalMatching: number;
};

// Until migration 20261208100000_company_directory_ghl is applied the
// company_directory view doesn't exist; the page then shows the Salesforce
// archive alone, as it did before.
function isMissingView(error: { code?: string; message: string }): boolean {
  return (
    error.code === "PGRST205" ||
    error.code === "42P01" ||
    /company_directory|company_ghl_inquiries|schema cache|does not exist/i.test(error.message)
  );
}

function fromSalesforceRow(row: SfDirectoryRow): CompanyDirectoryRow {
  return {
    source: "salesforce",
    id: row.sf_id,
    name: row.name,
    type: row.type,
    owner_name: row.owner_name,
    billing_city: row.billing_city,
    billing_state: row.billing_state,
    contact_count: row.contact_count,
    won_count: row.won_count,
    upcoming_booked_count: row.upcoming_booked_count,
    last_event_date: row.last_event_date,
    next_event_date: row.next_event_date,
    has_name_dupes: row.has_name_dupes,
    ghl_inquiry_count: 0,
    latest_inquiry_at: null,
    name_key: null,
  };
}

export async function listCompanies(
  filters: CompanyListFilters,
): Promise<CompanyListPage> {
  try {
    return await listFrom("company_directory", filters);
  } catch (error) {
    if (!(error instanceof ViewMissingError)) throw error;
    if (filters.source === "ghl") {
      return { companies: [], page: 1, pageCount: 1, totalMatching: 0 };
    }
    return await listFrom("sf_company_directory", {
      ...filters,
      sort: filters.sort === "inquiry" ? "recent" : filters.sort,
    });
  }
}

class ViewMissingError extends Error {}

async function listFrom(
  view: "company_directory" | "sf_company_directory",
  {
    search,
    type,
    source,
    bookedOnly,
    sort = "recent",
    dir,
    page = 1,
  }: CompanyListFilters,
): Promise<CompanyListPage> {
  const supabase = createServiceRoleSupabaseClient();

  let query = supabase.from(view).select("*", { count: "exact" });

  if (search) query = query.ilike("name", `%${escapeLike(search)}%`);
  if (type) query = query.eq("type", type);
  if (source && view === "company_directory") {
    query = query.filter("source", "eq", source);
  }
  if (bookedOnly) query = query.gt("won_count", 0);

  const { column, defaultDir } = SORT_COLUMNS[sort];
  const ascending = (dir ?? defaultDir) === "asc";
  // Rows without a value (no events yet, no type, ...) always sink to the
  // bottom regardless of direction.
  query = query.order(column, { ascending, nullsFirst: false });
  if (column !== "name") {
    query = query.order("name", { ascending: true });
  }

  const from = (page - 1) * PAGE_SIZE;
  const { data, count, error } = await query.range(from, from + PAGE_SIZE - 1);
  if (error) {
    if (view === "company_directory" && isMissingView(error)) {
      throw new ViewMissingError(error.message);
    }
    throw new Error(`Could not list companies: ${error.message}`);
  }

  const totalMatching = count ?? 0;
  return {
    companies:
      view === "company_directory"
        ? (data as CompanyDirectoryRow[])
        : (data as SfDirectoryRow[]).map(fromSalesforceRow),
    page,
    pageCount: Math.max(1, Math.ceil(totalMatching / PAGE_SIZE)),
    totalMatching,
  };
}

// Distinct account types for the list filter (their org uses a handful, e.g.
// Corporate / Non-Profit). Small table scan, fine at this size.
export async function listCompanyTypes(): Promise<string[]> {
  const supabase = createServiceRoleSupabaseClient();

  const types = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("sf_accounts")
      .select("type")
      .not("type", "is", null)
      .range(from, from + 999);
    if (error) throw new Error(`Could not list types: ${error.message}`);
    for (const row of data) if (row.type) types.add(row.type);
    if (data.length < 1000) break;
  }
  return [...types].sort((a, b) => a.localeCompare(b));
}

export type CompanyDetail =
  | {
      kind: "salesforce";
      account: SfAccountRow;
      stats: CompanyDirectoryRow | null;
      contacts: SfContactRow[];
      opportunities: SfOpportunityRow[];
      /** PandaDoc documents from the archive, keyed by opportunity sf_id. */
      documentsByOpportunity: Map<string, SfPandaDocDocumentRow[]>;
      /** Other staged accounts whose name matches this one. */
      duplicates: CompanyDirectoryRow[];
      /** Portal events imported from these opportunities, keyed by opportunity sf_id. */
      portalEventByOpportunity: Map<string, string>;
      /** GHL inquiries whose company name matches this account, newest first. */
      ghlInquiries: GhlInquiryRow[];
      /** Names merged into this company. */
      mergedNames: MergedName[];
      /** GHL-only companies at the same email domain (merge suggestions). */
      domainMatches: DomainMatch[];
    }
  | {
      kind: "ghl";
      stats: CompanyDirectoryRow;
      ghlInquiries: GhlInquiryRow[];
      mergedNames: MergedName[];
      /** Companies at the same email domain (merge suggestions). */
      domainMatches: DomainMatch[];
    };

// GHL inquiries for one company name key, newest first. Fails soft (before
// the migration, or on a read error) to none.
async function loadGhlInquiries(
  supabase: ReturnType<typeof createServiceRoleSupabaseClient>,
  nameKey: string | null,
): Promise<GhlInquiryRow[]> {
  if (!nameKey) return [];
  const { data, error } = await supabase
    .from("company_ghl_inquiries")
    .select("*")
    .eq("name_key", nameKey)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("GHL inquiries for company lookup failed", error.message);
    return [];
  }
  return data as GhlInquiryRow[];
}

// The combined directory row for one company, or the Salesforce-only row
// before the migration.
async function loadDirectoryRow(
  supabase: ReturnType<typeof createServiceRoleSupabaseClient>,
  id: string,
): Promise<CompanyDirectoryRow | null> {
  const { data, error } = await supabase
    .from("company_directory")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (!error) return (data as CompanyDirectoryRow | null) ?? null;
  if (!isMissingView(error)) {
    throw new Error(`Could not load stats: ${error.message}`);
  }
  const fallback = await supabase
    .from("sf_company_directory")
    .select("*")
    .eq("sf_id", id)
    .maybeSingle();
  if (fallback.error) {
    throw new Error(`Could not load stats: ${fallback.error.message}`);
  }
  return fallback.data ? fromSalesforceRow(fallback.data as SfDirectoryRow) : null;
}

// Opportunity history is rendered in full; cap defensively far above the
// busiest account seen (Wells Fargo: 115).
const OPPORTUNITY_LIMIT = 500;

// Keeps each .in() filter well inside PostgREST's URL length limit.
const DOCUMENT_LOOKUP_CHUNK = 150;

// PandaDoc documents for a set of opportunities, oldest first per
// opportunity. Documents deleted in PandaDoc are skipped — their links are
// dead.
async function loadDocumentsByOpportunity(
  supabase: ReturnType<typeof createServiceRoleSupabaseClient>,
  opportunityIds: string[],
): Promise<Map<string, SfPandaDocDocumentRow[]>> {
  const chunks: string[][] = [];
  for (let i = 0; i < opportunityIds.length; i += DOCUMENT_LOOKUP_CHUNK) {
    chunks.push(opportunityIds.slice(i, i + DOCUMENT_LOOKUP_CHUNK));
  }

  const pages = await Promise.all(
    chunks.map((ids) =>
      supabase
        .from("sf_pandadoc_documents")
        .select(
          "sf_id, name, opportunity_id, pandadoc_uuid, status, template_name, total, sf_created_at",
        )
        .in("opportunity_id", ids)
        .not("pandadoc_uuid", "is", null)
        .not("is_deleted", "is", true)
        .order("sf_created_at", { ascending: true }),
    ),
  );

  const byOpportunity = new Map<string, SfPandaDocDocumentRow[]>();
  for (const { data, error } of pages) {
    if (error) throw new Error(`Could not load documents: ${error.message}`);
    for (const doc of data) {
      if (!doc.opportunity_id) continue;
      const docs = byOpportunity.get(doc.opportunity_id) ?? [];
      docs.push(doc);
      byOpportunity.set(doc.opportunity_id, docs);
    }
  }
  return byOpportunity;
}

export async function getCompanyDetail(
  id: string,
): Promise<CompanyDetail | null> {
  const supabase = createServiceRoleSupabaseClient();

  // A company known only from GHL inquiries.
  if (ghlCompanyKeyFromId(id)) {
    const stats = await loadDirectoryRow(supabase, id);
    if (!stats) return null;
    const [ghlInquiries, mergedNames, domainMatches] = await Promise.all([
      loadGhlInquiries(supabase, stats.name_key),
      loadMergedNames(supabase, stats.name_key),
      loadDomainMatches(supabase, stats.name_key, "ghl"),
    ]);
    return { kind: "ghl", stats, ghlInquiries, mergedNames, domainMatches };
  }

  const sfId = id;
  const { data: account, error: accountError } = await supabase
    .from("sf_accounts")
    .select("*")
    .eq("sf_id", sfId)
    .maybeSingle();
  if (accountError) {
    throw new Error(`Could not load account: ${accountError.message}`);
  }
  if (!account) return null;

  const stats = await loadDirectoryRow(supabase, sfId);

  const nameKey = stats?.name_key ?? null;
  const [
    contacts,
    opportunities,
    duplicates,
    ghlInquiries,
    mergedNames,
    domainMatches,
  ] = await Promise.all([
    supabase
      .from("sf_contacts")
      .select("*")
      .eq("account_id", sfId)
      .order("last_name", { ascending: true, nullsFirst: false })
      .order("first_name", { ascending: true, nullsFirst: false }),
    supabase
      .from("sf_opportunities")
      .select("*")
      .eq("account_id", sfId)
      .order("event_date", { ascending: false, nullsFirst: false })
      .order("close_date", { ascending: false, nullsFirst: false })
      .limit(OPPORTUNITY_LIMIT),
    loadDuplicates(supabase, sfId, account.name, nameKey),
    loadGhlInquiries(supabase, nameKey),
    loadMergedNames(supabase, nameKey),
    loadDomainMatches(supabase, nameKey, "salesforce"),
  ]);

  if (contacts.error) {
    throw new Error(`Could not load contacts: ${contacts.error.message}`);
  }
  if (opportunities.error) {
    throw new Error(
      `Could not load opportunities: ${opportunities.error.message}`,
    );
  }

  const documentsByOpportunity = await loadDocumentsByOpportunity(
    supabase,
    opportunities.data.map((opp) => opp.sf_id),
  );

  const portalEventByOpportunity = await loadPortalEventsByOpportunity(
    supabase,
    opportunities.data.map((opp) => opp.sf_id),
  );

  return {
    kind: "salesforce",
    account,
    stats,
    contacts: contacts.data,
    opportunities: opportunities.data,
    documentsByOpportunity,
    duplicates,
    portalEventByOpportunity,
    ghlInquiries,
    mergedNames,
    domainMatches,
  };
}

// Other Salesforce accounts that are the same company by name: matched by
// the company name key once the migration is in, else case-insensitively.
async function loadDuplicates(
  supabase: ReturnType<typeof createServiceRoleSupabaseClient>,
  sfId: string,
  name: string | null,
  nameKey: string | null,
): Promise<CompanyDirectoryRow[]> {
  if (nameKey) {
    const { data, error } = await supabase
      .from("company_directory")
      .select("*")
      .eq("source", "salesforce")
      .eq("name_key", nameKey)
      .neq("id", sfId)
      .order("won_count", { ascending: false });
    if (error) throw new Error(`Could not load duplicates: ${error.message}`);
    return data as CompanyDirectoryRow[];
  }
  if (!name) return [];
  const { data, error } = await supabase
    .from("sf_company_directory")
    .select("*")
    .ilike("name", escapeLike(name))
    .neq("sf_id", sfId)
    .order("won_count", { ascending: false });
  if (error) throw new Error(`Could not load duplicates: ${error.message}`);
  return (data as SfDirectoryRow[]).map(fromSalesforceRow);
}

// Booked Salesforce events brought into the portal by the import, so the
// booking history can link to them. A failed read (e.g. before the
// salesforce events migration) just leaves the links off.
async function loadPortalEventsByOpportunity(
  supabase: ReturnType<typeof createServiceRoleSupabaseClient>,
  opportunityIds: string[],
): Promise<Map<string, string>> {
  const byOpportunity = new Map<string, string>();
  for (let i = 0; i < opportunityIds.length; i += DOCUMENT_LOOKUP_CHUNK) {
    const { data, error } = await supabase
      .from("events")
      .select("id, sf_opportunity_id")
      .in("sf_opportunity_id", opportunityIds.slice(i, i + DOCUMENT_LOOKUP_CHUNK));
    if (error) {
      console.error("Portal events for company lookup failed", error.message);
      return byOpportunity;
    }
    for (const row of data as { id: string; sf_opportunity_id: string | null }[]) {
      if (row.sf_opportunity_id) byOpportunity.set(row.sf_opportunity_id, row.id);
    }
  }
  return byOpportunity;
}
