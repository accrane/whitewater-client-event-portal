import "server-only";

import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

// Manual company merges and email-domain merge suggestions for the Companies
// page (migration 20261216100000_company_merges_and_domains). A merge maps
// a GoHighLevel-only company's name key to another company's key, so its
// inquiries, and future inquiries typed the same way, land under that
// company. Salesforce companies are never merged away: the archive stays as
// Salesforce had it.

type Supabase = ReturnType<typeof createServiceRoleSupabaseClient>;
type DirectoryRow = Database["public"]["Views"]["company_directory"]["Row"];

/** A name merged into this company. */
export type MergedName = {
  fromKey: string;
  /** The name as a client typed it, when an inquiry still carries it. */
  example: string | null;
  inquiryCount: number;
  mergedBy: string | null;
  createdAt: string;
};

/** Another company whose people share an email domain with this one. */
export type DomainMatch = {
  id: string;
  name: string | null;
  source: DirectoryRow["source"];
  nameKey: string;
  domains: string[];
  people: number;
};

/** A company a GHL-only company can be merged into. */
export type MergeTarget = {
  id: string;
  name: string | null;
  source: DirectoryRow["source"];
  nameKey: string;
  wonCount: number;
  inquiryCount: number;
};

// Before the migration these reads fail; the page then shows no merges.
function softFail(what: string, error: { message: string }): [] {
  console.error(`${what} failed`, error.message);
  return [];
}

export async function loadMergedNames(
  supabase: Supabase,
  intoKey: string | null,
): Promise<MergedName[]> {
  if (!intoKey) return [];
  const { data, error } = await supabase
    .from("company_merges")
    .select("*")
    .eq("into_key", intoKey)
    .order("created_at", { ascending: false });
  if (error) return softFail("Company merges lookup", error);
  if (data.length === 0) return [];

  const { data: inquiries, error: inquiryError } = await supabase
    .from("company_ghl_inquiries")
    .select("entered_key, company_name")
    .in(
      "entered_key",
      data.map((row) => row.from_key),
    )
    .order("created_at", { ascending: false });
  if (inquiryError) console.error("Merged inquiries lookup failed", inquiryError.message);

  return data.map((row) => {
    const typed = (inquiries ?? []).filter((i) => i.entered_key === row.from_key);
    return {
      fromKey: row.from_key,
      example: typed.find((i) => i.company_name)?.company_name ?? null,
      inquiryCount: typed.length,
      mergedBy: row.merged_by,
      createdAt: row.created_at,
    };
  });
}

// One directory row per name key: the Salesforce account with the most
// bookings when several share the key, else the GHL-only company.
function bestRowPerKey(rows: DirectoryRow[]): Map<string, DirectoryRow> {
  const byKey = new Map<string, DirectoryRow>();
  for (const row of rows) {
    if (!row.name_key) continue;
    const current = byKey.get(row.name_key);
    if (
      !current ||
      (row.source === "salesforce" && current.source !== "salesforce") ||
      (row.source === current.source && row.won_count > current.won_count)
    ) {
      byKey.set(row.name_key, row);
    }
  }
  return byKey;
}

const DOMAIN_MATCH_LIMIT = 8;

// Other companies whose people use the same business email domain as this
// company's. On a GHL-only company every match is offered (merge this one
// into it); on a Salesforce company only GHL-only matches are (merge them
// here), since Salesforce accounts aren't merged.
export async function loadDomainMatches(
  supabase: Supabase,
  nameKey: string | null,
  thisSource: DirectoryRow["source"],
): Promise<DomainMatch[]> {
  if (!nameKey) return [];
  const own = await supabase
    .from("company_email_domains")
    .select("email_domain")
    .eq("name_key", nameKey);
  if (own.error) return softFail("Company domains lookup", own.error);
  const domains = own.data.map((row) => row.email_domain);
  if (domains.length === 0) return [];

  const others = await supabase
    .from("company_email_domains")
    .select("*")
    .in("email_domain", domains)
    .neq("name_key", nameKey);
  if (others.error) return softFail("Domain matches lookup", others.error);

  const byKey = new Map<string, { domains: string[]; people: number }>();
  for (const row of others.data) {
    const entry = byKey.get(row.name_key) ?? { domains: [], people: 0 };
    entry.domains.push(row.email_domain);
    entry.people += row.people;
    byKey.set(row.name_key, entry);
  }
  if (byKey.size === 0) return [];

  const rows = await supabase
    .from("company_directory")
    .select("*")
    .in("name_key", [...byKey.keys()]);
  if (rows.error) return softFail("Domain match companies lookup", rows.error);

  return [...bestRowPerKey(rows.data as DirectoryRow[]).values()]
    .filter((row) => thisSource === "ghl" || row.source === "ghl")
    .map((row) => {
      const match = byKey.get(row.name_key!)!;
      return {
        id: row.id,
        name: row.name,
        source: row.source,
        nameKey: row.name_key!,
        domains: match.domains.sort(),
        people: match.people,
      };
    })
    .sort((a, b) => b.people - a.people)
    .slice(0, DOMAIN_MATCH_LIMIT);
}

function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, (char) => `\\${char}`);
}

// Companies whose name contains the search, for the "Merge into" picker.
export async function searchMergeTargets(
  search: string,
  excludeKey: string,
): Promise<MergeTarget[]> {
  const term = search.trim();
  if (!term) return [];
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("company_directory")
    .select("*")
    .ilike("name", `%${escapeLike(term)}%`)
    .neq("name_key", excludeKey)
    .order("won_count", { ascending: false })
    .order("ghl_inquiry_count", { ascending: false })
    .order("name", { ascending: true })
    .limit(40);
  if (error) throw new Error(`Could not search companies: ${error.message}`);

  return [...bestRowPerKey(data as DirectoryRow[]).values()]
    .slice(0, 10)
    .map((row) => ({
      id: row.id,
      name: row.name,
      source: row.source,
      nameKey: row.name_key!,
      wonCount: row.won_count,
      inquiryCount: row.ghl_inquiry_count,
    }));
}

// The page a name key's company lives on.
async function companyIdForKey(supabase: Supabase, key: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("company_directory")
    .select("*")
    .eq("name_key", key);
  if (error) throw new Error(`Could not find the company: ${error.message}`);
  return bestRowPerKey(data as DirectoryRow[]).get(key)?.id ?? null;
}

/**
 * Merges the GHL-only company `fromKey` into the company `intoKey`. Names
 * already merged into `fromKey` move along with it. Returns the target's
 * page id.
 */
export async function mergeCompany(
  fromKey: string,
  intoKey: string,
  mergedBy: string | null,
): Promise<string> {
  if (!fromKey || !intoKey) throw new Error("Pick a company to merge into.");
  if (fromKey === intoKey) throw new Error("A company can't be merged into itself.");
  const supabase = createServiceRoleSupabaseClient();

  const { data: source, error: sourceError } = await supabase
    .from("company_directory")
    .select("source")
    .eq("name_key", fromKey);
  if (sourceError) throw new Error(`Could not check the company: ${sourceError.message}`);
  if (source.length === 0) throw new Error("That company no longer exists.");
  if (source.some((row) => row.source === "salesforce")) {
    throw new Error("Salesforce companies can't be merged away.");
  }

  const targetId = await companyIdForKey(supabase, intoKey);
  if (!targetId) throw new Error("The company to merge into no longer exists.");

  const { error: moveError } = await supabase
    .from("company_merges")
    .update({ into_key: intoKey })
    .eq("into_key", fromKey);
  if (moveError) throw new Error(`Could not merge: ${moveError.message}`);

  const { error } = await supabase
    .from("company_merges")
    .upsert({ from_key: fromKey, into_key: intoKey, merged_by: mergedBy });
  if (error) throw new Error(`Could not merge: ${error.message}`);

  return targetId;
}

/** Undoes a merge: the name becomes its own company again. */
export async function unmergeCompany(fromKey: string): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const { error } = await supabase.from("company_merges").delete().eq("from_key", fromKey);
  if (error) throw new Error(`Could not undo the merge: ${error.message}`);
}
