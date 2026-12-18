import { appConfig } from "@/lib/env";
import { getGhlApiHeaders, ghlFetch } from "@/lib/ghl/client";
import {
  findDateOfInterest,
  findFieldNumber,
  findFieldString,
  findFieldText,
} from "@/lib/ghl/field-values";
import {
  INQUIRY_FIELD_IDS,
  type OpportunityInquiry,
} from "@/lib/ghl/inquiry-fields";
import { cachedGhlLookup, GhlLookupError } from "@/lib/ghl/lookup-cache";

// Read-only lookups for the admin Opportunities views. Same degrade rules as
// location-data: any GHL problem returns an empty result so pages keep
// rendering.

export type GhlPipelineStage = {
  id: string;
  name: string;
  position: number;
};

export type GhlPipeline = {
  id: string;
  name: string;
  stages: GhlPipelineStage[];
};

// Why the pipeline couldn't be loaded, in words a deployer can act on. Used
// by the Opportunities page only when fetchConfiguredPipeline returned null,
// so the extra request happens on the failure path alone.
export async function describePipelineProblem(): Promise<string> {
  const { accessToken, apiBaseUrl, locationId, pipelineId } = appConfig.ghl;
  const missing = [
    !accessToken ? "GHL_ACCESS_TOKEN" : null,
    !locationId ? "GHL_LOCATION_ID" : null,
  ].filter(Boolean);
  if (missing.length > 0) {
    return `${missing.join(" and ")} ${missing.length === 1 ? "is" : "are"} not set in this environment.`;
  }

  try {
    const response = await ghlFetch(
      `${apiBaseUrl}/opportunities/pipelines?locationId=${encodeURIComponent(locationId as string)}`,
      { headers: getGhlApiHeaders(accessToken as string) },
    );
    if (!response.ok) {
      const text = (await response.text().catch(() => "")).slice(0, 200);
      return response.status === 401 || response.status === 403
        ? `GoHighLevel rejected the access token (${response.status}). The token in this environment may be expired or missing the opportunities/pipelines scope. ${text}`
        : `GoHighLevel responded ${response.status} listing pipelines. ${text}`;
    }
    const data = (await response.json()) as {
      pipelines?: { id?: string; name?: string }[];
    };
    const pipelines = (data.pipelines ?? []).filter((pipeline) => pipeline.id);
    if (pipelines.length === 0) {
      return `Location ${locationId} has no pipelines.`;
    }
    if (
      pipelineId &&
      !pipelines.some((pipeline) => pipeline.id === pipelineId)
    ) {
      const names = pipelines.map(
        (pipeline) => `${pipeline.name ?? "Unnamed"} (${pipeline.id})`,
      );
      return `GHL_PIPELINE_ID "${pipelineId}" is not a pipeline in this location. Available: ${names.join(", ")}.`;
    }
    return "Pipelines loaded but the request that renders the board failed; check the server log.";
  } catch (error) {
    return `Could not reach GoHighLevel: ${error instanceof Error ? error.message : String(error)}`;
  }
}

// The pipeline the portal works from (GHL_PIPELINE_ID), with its stages in
// board order. Falls back to the location's first pipeline when the id is
// unset so the view still renders something useful. Cached for a few minutes
// (lookup-cache.ts): a renamed or added stage shows within five minutes.
export const fetchConfiguredPipeline: () => Promise<GhlPipeline | null> =
  cachedGhlLookup<GhlPipeline | null>({
    key: [
      "configured-pipeline",
      appConfig.ghl.locationId ?? "",
      appConfig.ghl.pipelineId ?? "",
    ],
    label: "GHL pipelines lookup",
    fallback: () => null,
    load: loadConfiguredPipeline,
  });

async function loadConfiguredPipeline(): Promise<GhlPipeline | null> {
  const { accessToken, apiBaseUrl, locationId, pipelineId } = appConfig.ghl;
  if (!accessToken || !locationId) return null;

  const response = await ghlFetch(
    `${apiBaseUrl}/opportunities/pipelines?locationId=${encodeURIComponent(locationId)}`,
    { headers: getGhlApiHeaders(accessToken) },
  );
  if (!response.ok) {
    throw new GhlLookupError(`GHL responded ${response.status}`);
  }

  const data = (await response.json()) as {
    pipelines?: {
      id?: string;
      name?: string;
      stages?: { id?: string; name?: string; position?: number }[];
    }[];
  };

  const pipelines = (data.pipelines ?? []).filter((pipeline) => pipeline.id);
  const pipeline = pipelineId
    ? pipelines.find((candidate) => candidate.id === pipelineId)
    : pipelines[0];
  // Not cached as "missing": a misconfigured id should show up as soon as
  // it is fixed, and describePipelineProblem explains it meanwhile.
  if (!pipeline?.id) throw new GhlLookupError("configured pipeline not found");

  return {
    id: pipeline.id,
    name: pipeline.name || "Pipeline",
    stages: (pipeline.stages ?? [])
      .filter((stage) => stage.id)
      .map((stage, index) => ({
        id: stage.id as string,
        name: stage.name || `Stage ${index + 1}`,
        position: typeof stage.position === "number" ? stage.position : index,
      }))
      .sort((a, b) => a.position - b.position),
  };
}

export type GhlOpportunityContact = {
  id: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
};

export type GhlPipelineOpportunity = {
  id: string;
  name: string | null;
  status: string | null;
  pipelineStageId: string | null;
  monetaryValue: number | null;
  assignedTo: string | null;
  createdAt: string | null;
  // When the opportunity entered its current stage.
  lastStageChangeAt: string | null;
  // The contact's GHL tags (lower case), as the search embeds them — the
  // chase workflows' "waiting for response" tags among them.
  contactTags: string[];
  // Date of Interest custom field (yyyy-MM-dd) — the event date.
  eventDate: string | null;
  // Number of Guests custom field — the group size.
  guestCount: number | null;
  // Inquiry Type custom field — the group type (Wedding Inquiry, …).
  inquiryType: string | null;
  // Everything the inquiry form recorded, for the card's inquiry pop-up.
  inquiry: OpportunityInquiry;
  contact: GhlOpportunityContact | null;
};

function readInquiry(customFields: unknown, eventDate: string | null): OpportunityInquiry {
  const text = (id: string) => findFieldText(customFields, id);
  return {
    companyName: text(INQUIRY_FIELD_IDS.companyName),
    groupEventName: text(INQUIRY_FIELD_IDS.groupEventName),
    inquiryType: findFieldString(customFields, INQUIRY_FIELD_IDS.inquiryType),
    location: text(INQUIRY_FIELD_IDS.location),
    dateOfInterest: eventDate,
    numberOfGuests: findFieldNumber(customFields, INQUIRY_FIELD_IDS.numberOfGuests),
    activityInterest: text(INQUIRY_FIELD_IDS.activityInterest),
    message: text(INQUIRY_FIELD_IDS.message),
    catering: text(INQUIRY_FIELD_IDS.catering),
    venueRental: text(INQUIRY_FIELD_IDS.venueRental),
    visitedPrior: text(INQUIRY_FIELD_IDS.visitedPrior),
    dateFlexibility: text(INQUIRY_FIELD_IDS.dateFlexibility),
    accommodationInterest: text(INQUIRY_FIELD_IDS.accommodationInterest),
  };
}

export type GhlOpportunityStatus = "open" | "won" | "lost" | "abandoned";

// Every opportunity in the configured pipeline with the given status,
// following pagination. The search endpoint embeds the contact snapshot and
// custom fields, so one sweep covers cards and the Won contact list.
export async function searchPipelineOpportunities(
  status: GhlOpportunityStatus,
): Promise<GhlPipelineOpportunity[]> {
  return (await searchPipelineOpportunityPages(status)).opportunities;
}

export type PipelineOpportunitySearch = {
  opportunities: GhlPipelineOpportunity[];
  // GHL had more pages than `maxPages` allowed: the list is incomplete.
  truncated: boolean;
  // A page failed (error status or unreachable): the list is incomplete.
  failed: boolean;
};

const SEARCH_PAGE_SIZE = 100;

// The same sweep, saying whether it got everything. `maxPages` pages of 100.
export async function searchPipelineOpportunityPages(
  status: GhlOpportunityStatus,
  { maxPages = 10 }: { maxPages?: number } = {},
): Promise<PipelineOpportunitySearch> {
  const {
    accessToken,
    apiBaseUrl,
    locationId,
    pipelineId,
    dateOfInterestFieldId,
  } = appConfig.ghl;
  if (!accessToken || !locationId) {
    return { opportunities: [], truncated: false, failed: false };
  }

  const params = new URLSearchParams({
    location_id: locationId,
    limit: String(SEARCH_PAGE_SIZE),
    status,
  });
  if (pipelineId) params.set("pipeline_id", pipelineId);

  let url: string | null =
    `${apiBaseUrl}/opportunities/search?${params.toString()}`;
  const results: GhlPipelineOpportunity[] = [];
  let failed = false;

  try {
    for (let page = 0; url && page < maxPages; page++) {
      const response: Response = await ghlFetch(url, {
        headers: getGhlApiHeaders(accessToken),
      });
      if (!response.ok) {
        console.error("GHL opportunity search failed", response.status);
        failed = true;
        break;
      }

      const data = (await response.json()) as {
        opportunities?: {
          id?: string;
          name?: string;
          status?: string;
          pipelineStageId?: string;
          monetaryValue?: number;
          assignedTo?: string;
          createdAt?: string;
          lastStageChangeAt?: string;
          customFields?: unknown;
          contact?: {
            id?: string;
            name?: string;
            email?: string;
            phone?: string;
            tags?: unknown;
          };
        }[];
        meta?: { nextPageUrl?: string | null };
      };

      for (const opportunity of data.opportunities ?? []) {
        if (!opportunity.id) continue;

        const eventDate = dateOfInterestFieldId
          ? findDateOfInterest(opportunity.customFields, dateOfInterestFieldId)
          : null;
        const inquiry = readInquiry(opportunity.customFields, eventDate);

        results.push({
          id: opportunity.id,
          name: opportunity.name?.trim() || null,
          status: opportunity.status ?? null,
          pipelineStageId: opportunity.pipelineStageId ?? null,
          monetaryValue:
            typeof opportunity.monetaryValue === "number" &&
            Number.isFinite(opportunity.monetaryValue)
              ? opportunity.monetaryValue
              : null,
          assignedTo: opportunity.assignedTo ?? null,
          createdAt: opportunity.createdAt ?? null,
          lastStageChangeAt: opportunity.lastStageChangeAt ?? null,
          contactTags: Array.isArray(opportunity.contact?.tags)
            ? opportunity.contact.tags.filter(
                (tag): tag is string => typeof tag === "string",
              )
            : [],
          eventDate,
          guestCount: inquiry.numberOfGuests,
          inquiryType: inquiry.inquiryType,
          inquiry,
          contact: opportunity.contact?.id
            ? {
                id: opportunity.contact.id,
                name: opportunity.contact.name?.trim() || null,
                email: opportunity.contact.email?.trim() || null,
                phone: opportunity.contact.phone?.trim() || null,
              }
            : null,
        });
      }

      url = data.meta?.nextPageUrl ?? null;
    }
  } catch (error) {
    console.error("GHL opportunity search failed", error);
    failed = true;
  }

  return {
    opportunities: results,
    truncated: !failed && Boolean(url),
    failed,
  };
}

// A won opportunity as the Won tab lists it: just what the table shows, so
// the cached list stays small.
export type WonOpportunityRow = {
  id: string;
  name: string | null;
  assignedTo: string | null;
  monetaryValue: number | null;
  eventDate: string | null;
  contact: GhlOpportunityContact | null;
};

export type WonOpportunityList = {
  rows: WonOpportunityRow[];
  truncated: boolean;
  // When this list was read from GHL (ISO), for the "as of" note.
  loadedAt: string;
};

// Up to 3,000 won opportunities (30 pages). Won deals change rarely, so the
// list is cached for five minutes; a deal marked won in GHL shows up on the
// Won tab within that time.
export const WON_LIST_MAX_PAGES = 30;

export const listWonOpportunities: () => Promise<WonOpportunityList | null> =
  cachedGhlLookup<WonOpportunityList | null>({
    key: [
      "won-opportunities",
      appConfig.ghl.locationId ?? "",
      appConfig.ghl.pipelineId ?? "",
    ],
    label: "GHL won opportunities lookup",
    fallback: () => null,
    load: async () => {
      const search = await searchPipelineOpportunityPages("won", {
        maxPages: WON_LIST_MAX_PAGES,
      });
      // A partial list isn't cached: the next view tries again.
      if (search.failed) throw new GhlLookupError("won search incomplete");
      return {
        rows: search.opportunities.map((opportunity) => ({
          id: opportunity.id,
          name: opportunity.name,
          assignedTo: opportunity.assignedTo,
          monetaryValue: opportunity.monetaryValue,
          eventDate: opportunity.eventDate,
          contact: opportunity.contact,
        })),
        truncated: search.truncated,
        loadedAt: new Date().toISOString(),
      };
    },
  });
