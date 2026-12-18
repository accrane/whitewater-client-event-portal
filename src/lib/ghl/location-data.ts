import { appConfig } from "@/lib/env";
import { getGhlApiHeaders, ghlFetch } from "@/lib/ghl/client";
import { findDateOfInterest } from "@/lib/ghl/field-values";
import { cachedGhlLookup, GhlLookupError } from "@/lib/ghl/lookup-cache";

// Read-only lookups against the GHL location. Every function degrades to an
// empty result when GHL is unconfigured or unreachable — the calendar must
// keep working without it.

export type GhlUser = {
  id: string;
  name: string;
  email: string | null;
  // GHL location role: "user" (ACCOUNT-USER) or "admin" (ACCOUNT-ADMIN).
  role: string | null;
};

// Cached for a few minutes (lookup-cache.ts): a new GHL user shows up in
// pickers within five minutes.
export const listGhlUsers: () => Promise<GhlUser[]> = cachedGhlLookup({
  key: ["users", appConfig.ghl.locationId ?? ""],
  label: "GHL users lookup",
  fallback: () => [],
  load: loadGhlUsers,
});

async function loadGhlUsers(): Promise<GhlUser[]> {
  const { accessToken, apiBaseUrl, locationId } = appConfig.ghl;
  if (!accessToken || !locationId) return [];

  const response = await ghlFetch(
    `${apiBaseUrl}/users/?locationId=${encodeURIComponent(locationId)}`,
    { headers: getGhlApiHeaders(accessToken) },
  );
  if (!response.ok) {
    throw new GhlLookupError(`GHL responded ${response.status}`);
  }

  const data = (await response.json()) as {
    users?: {
      id?: string;
      name?: string;
      firstName?: string;
      lastName?: string;
      email?: string;
      roles?: { type?: string; role?: string };
    }[];
  };

  return (data.users ?? [])
    .filter((user) => user.id)
    .map((user) => ({
      id: user.id as string,
      name:
        user.name ||
        [user.firstName, user.lastName].filter(Boolean).join(" ") ||
        user.email ||
        (user.id as string),
      email: user.email ?? null,
      role: user.roles?.role ?? null,
    }));
}

// Coordinator pickers only offer staff coordinators (GHL ACCOUNT-USER); admins
// (ACCOUNT-ADMIN) own the location but never work events themselves.
export async function listGhlCoordinatorUsers(): Promise<GhlUser[]> {
  const users = await listGhlUsers();
  return users.filter((user) => user.role === "user");
}

export type GhlOpportunity = {
  id: string;
  name: string | null;
  contactId: string | null;
  assignedTo: string | null;
  monetaryValue: number | null;
  customFields: unknown;
  pipelineId: string | null;
  pipelineStageId: string | null;
  // "open", "won", "lost" or "abandoned".
  status: string | null;
};

export async function fetchOpportunity(
  opportunityId: string,
): Promise<GhlOpportunity | null> {
  const { accessToken, apiBaseUrl } = appConfig.ghl;
  if (!accessToken) return null;

  try {
    const response = await ghlFetch(
      `${apiBaseUrl}/opportunities/${encodeURIComponent(opportunityId)}`,
      { headers: getGhlApiHeaders(accessToken) },
    );
    if (!response.ok) {
      console.error("GHL opportunity fetch failed", response.status);
      return null;
    }

    const data = (await response.json()) as {
      opportunity?: {
        id?: string;
        name?: string;
        contactId?: string;
        assignedTo?: string;
        monetaryValue?: number;
        customFields?: unknown;
        pipelineId?: string;
        pipelineStageId?: string;
        status?: string;
      };
    };
    const opportunity = data.opportunity;
    if (!opportunity?.id) return null;

    return {
      id: opportunity.id,
      name: opportunity.name ?? null,
      contactId: opportunity.contactId ?? null,
      assignedTo: opportunity.assignedTo ?? null,
      monetaryValue:
        typeof opportunity.monetaryValue === "number" &&
        Number.isFinite(opportunity.monetaryValue)
          ? opportunity.monetaryValue
          : null,
      customFields: opportunity.customFields,
      pipelineId: opportunity.pipelineId ?? null,
      pipelineStageId: opportunity.pipelineStageId ?? null,
      status: opportunity.status ?? null,
    };
  } catch (error) {
    console.error("GHL opportunity fetch failed", error);
    return null;
  }
}

// Maps opportunity custom-field keys (e.g. "opportunity.date_of_interest")
// to their field ids, so lookups stay readable and location-portable.
// Cached for a few minutes as [key, id] pairs (the data cache stores JSON);
// each caller gets its own Map.
const loadFieldIndexEntries = cachedGhlLookup<[string, string][]>({
  key: ["opportunity-field-index", appConfig.ghl.locationId ?? ""],
  label: "GHL custom fields lookup",
  fallback: () => [],
  load: async () => {
    const { accessToken, apiBaseUrl, locationId } = appConfig.ghl;
    if (!accessToken || !locationId) return [];

    const response = await ghlFetch(
      `${apiBaseUrl}/locations/${encodeURIComponent(locationId)}/customFields?model=opportunity`,
      { headers: getGhlApiHeaders(accessToken) },
    );
    if (!response.ok) {
      throw new GhlLookupError(`GHL responded ${response.status}`);
    }

    const data = (await response.json()) as {
      customFields?: { id?: string; fieldKey?: string }[];
    };

    const entries: [string, string][] = [];
    for (const field of data.customFields ?? []) {
      if (field.id && field.fieldKey) entries.push([field.fieldKey, field.id]);
    }
    return entries;
  },
});

export async function fetchOpportunityFieldIndex(): Promise<Map<string, string>> {
  return new Map(await loadFieldIndexEntries());
}

// Live "Date of Interest" per opportunity id (yyyy-MM-dd), straight from GHL
// so coordinators always see the client's current requested date.
export async function fetchDatesOfInterest(): Promise<Map<string, string>> {
  const { accessToken, apiBaseUrl, locationId, dateOfInterestFieldId } =
    appConfig.ghl;
  const dates = new Map<string, string>();
  if (!accessToken || !locationId || !dateOfInterestFieldId) return dates;

  let url: string | null =
    `${apiBaseUrl}/opportunities/search?location_id=${encodeURIComponent(locationId)}&limit=100`;

  try {
    // Follow pagination a few pages deep; active opportunities land early.
    for (let page = 0; url && page < 5; page++) {
      const response: Response = await ghlFetch(url, {
        headers: getGhlApiHeaders(accessToken),
      });
      if (!response.ok) {
        console.error("GHL opportunity search failed", response.status);
        return dates;
      }

      const data = (await response.json()) as {
        opportunities?: { id?: string; customFields?: unknown }[];
        meta?: { nextPageUrl?: string | null };
      };

      for (const opportunity of data.opportunities ?? []) {
        if (!opportunity.id) continue;
        const date = findDateOfInterest(
          opportunity.customFields,
          dateOfInterestFieldId,
        );
        if (date) dates.set(opportunity.id, date);
      }

      url = data.meta?.nextPageUrl ?? null;
    }
  } catch (error) {
    console.error("GHL opportunity search failed", error);
  }

  return dates;
}
