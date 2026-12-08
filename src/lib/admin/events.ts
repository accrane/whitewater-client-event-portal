import { isIsoDate, normalizeEventEnd } from "@/lib/dates/event-dates";
import { fetchGhlContact, upsertFacilitatorContact } from "@/lib/ghl/contacts";
import { listGhlCoordinatorUsers } from "@/lib/ghl/location-data";
import { clearEventLinkFromContact } from "@/lib/ghl/event-link";
import {
  assignOpportunityCoordinator,
  clearEventIdFromOpportunity,
  writeOpportunityEventDetails,
  writeOpportunityFacilitator,
} from "@/lib/ghl/opportunity-sync";
import { normalizeMealPlan, type MealPlan } from "@/lib/meal-plan";
import {
  normalizeHiddenPortalCards,
  type PortalCardKey,
} from "@/lib/portal-cards";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { GhlEventSnapshot } from "@/types/portal";

import { buildChecklistReviewCountsByEvent } from "./checklist-review-presenters";
import { coordinatorScopeFilter, type CurrentCoordinator } from "./event-filters";
import { buildReviewedUploadMetadata } from "./upload-review-presenters";
import {
  buildReviewedVendorMetadata,
  buildVendorReviewCountsByEvent,
} from "./vendor-submission-presenters";
import type { Database, Json } from "@/types/database";
import {
  parseSalesforceInfo,
  type SalesforceEventInfo,
} from "@/lib/salesforce/event-import";

type EventRow = Database["public"]["Tables"]["events"]["Row"];
type ChecklistSectionRow =
  Database["public"]["Tables"]["event_checklist_sections"]["Row"];
type VendorRow = Database["public"]["Tables"]["vendors"]["Row"];
type UploadRow = Database["public"]["Tables"]["uploads"]["Row"];

export type InquirySource = "form" | "phone" | "salesforce";

export type AdminEventListItem = {
  id: string;
  ghlEventRecordId: string | null;
  status: EventRow["status"];
  eventName: string;
  eventType: string | null;
  // First day (GHL Date of Interest).
  eventDate: string | null;
  // Last day of a multi-day event; null for a one-day event.
  eventEndDate: string | null;
  coordinatorName: string | null;
  coordinatorEmail: string | null;
  coordinatorGhlUserId: string | null;
  numberOfGuests: number | null;
  clientPortalUrl: string | null;
  launchedAt: string | null;
  lastSyncedAt: string | null;
  lastSyncStatus: EventRow["last_sync_status"];
  checklistReviewCount: number;
  vendorReviewCount: number;
  createdAt: string;
  // "form" = website inquiry via the GHL webhook; "phone" = taken on the
  // portal's New inquiry page; "salesforce" = a booked Salesforce event
  // brought in by the import (no GHL records until it is moved into GHL).
  inquirySource: InquirySource;
  // Fast-track event (date inside two weeks, or ticked at intake).
  expedited: boolean;
};

export type AdminEventDetail = AdminEventListItem & {
  ghlContactId: string | null;
  ghlOpportunityId: string | null;
  // Imported from Salesforce: the opportunity it came from and what
  // Salesforce knew (ghl_snapshot.salesforce). null for other events.
  sfOpportunityId: string | null;
  salesforce: SalesforceEventInfo | null;
  hasPortalTokenHash: boolean;
  publicExpiresAt: string | null;
  expiredAt: string | null;
  firstViewedAt: string | null;
  lastViewedAt: string | null;
  viewCount: number;
  lastSyncError: string | null;
  updatedAt: string;
  arrivalTime: string | null;
  meetingLocation: string | null;
  value: number | null;
  activityPassCount: number | null;
  numberOfParkingPasses: number | null;
  numberOfStorageBins: number | null;
  coordinatorPhone: string | null;
  proposalUrl: string | null;
  revisedProposalUrl: string | null;
  contractUrl: string | null;
  invoiceUrl: string | null;
  paymentUrl: string | null;
  paymentStatus: string | null;
  facilitatorName: string | null;
  facilitatorEmail: string | null;
  facilitatorPhone: string | null;
  facilitatorStatus: string | null;
  facilitatorSameAsContact: boolean;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  // The client's company: the inquiry's Company/Organization Name, or the
  // Salesforce account on an imported event.
  companyName: string | null;
  // Client portal cards switched off for this event (keys from PORTAL_CARDS).
  hiddenPortalCards: PortalCardKey[];
  // Planned menu: meals with a time and the catering items under each.
  mealPlan: MealPlan;
};

export type AdminEventVendor = {
  id: string;
  vendorType: string | null;
  companyName: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  metadata: Json;
  createdAt: string;
};

export type AdminEventUpload = {
  id: string;
  fileName: string;
  fileMimeType: string;
  fileSizeBytes: number;
  storageBucket: string;
  storagePath: string;
  status: UploadRow["status"];
  uploadedBy: string;
  uploadedAt: string;
  metadata: Json;
  signedUrl: string | null;
};

const LIST_COLUMNS =
  "id, ghl_event_record_id, status, client_portal_url, launched_at, last_synced_at, last_sync_status, ghl_snapshot, created_at, inquiry_source, expedited";

type EventListRow = Pick<
  EventRow,
  | "id"
  | "ghl_event_record_id"
  | "status"
  | "client_portal_url"
  | "launched_at"
  | "last_synced_at"
  | "last_sync_status"
  | "ghl_snapshot"
  | "created_at"
  | "inquiry_source"
  | "expedited"
>;

// .in() lists ride in the request URL; same chunk size as companies.ts.
const IN_CHUNK = 150;

function chunk<T>(values: T[]): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += IN_CHUNK) {
    chunks.push(values.slice(index, index + IN_CHUNK));
  }
  return chunks;
}

// List rows plus their needs-review counts (checklist sections the client
// marked ready for review, client-submitted vendors), read for just these
// events.
async function toListItems(
  rows: EventListRow[],
): Promise<AdminEventListItem[]> {
  if (rows.length === 0) return [];

  const supabase = createServiceRoleSupabaseClient();
  const idChunks = chunk(rows.map((row) => row.id));
  const [sectionResults, vendorResults] = await Promise.all([
    Promise.all(
      idChunks.map((ids) =>
        supabase
          .from("event_checklist_sections")
          .select("event_id, status")
          .eq("status", "ready_for_review")
          .in("event_id", ids),
      ),
    ),
    Promise.all(
      idChunks.map((ids) =>
        supabase.from("vendors").select("event_id, metadata").in("event_id", ids),
      ),
    ),
  ]);

  const reviewSections: Pick<ChecklistSectionRow, "event_id" | "status">[] = [];
  for (const result of sectionResults) {
    if (result.error) {
      throw new Error(
        `Unable to load checklist review counts: ${result.error.message}`,
      );
    }
    reviewSections.push(...((result.data ?? []) as typeof reviewSections));
  }

  const vendors: Pick<VendorRow, "event_id" | "metadata">[] = [];
  for (const result of vendorResults) {
    if (result.error) {
      throw new Error(`Unable to load vendor review counts: ${result.error.message}`);
    }
    vendors.push(...((result.data ?? []) as typeof vendors));
  }

  const reviewCounts = buildChecklistReviewCountsByEvent(reviewSections);
  const vendorReviewCounts = buildVendorReviewCountsByEvent(vendors);

  return rows.map((row) =>
    mapEventRowToListItem({
      row,
      checklistReviewCount: reviewCounts.get(row.id) ?? 0,
      vendorReviewCount: vendorReviewCounts.get(row.id) ?? 0,
    }),
  );
}

export const EVENTS_PAGE_SIZE = 50;

export type AdminEventStatusFilter = "all" | "draft" | "launched" | "past";

export type AdminEventListPage = {
  events: AdminEventListItem[];
  // Events matching the tab and the search.
  total: number;
  // Per tab, ignoring the search (what the tab labels show).
  counts: Record<AdminEventStatusFilter, number>;
};

// Search terms go inside a PostgREST or() filter, where commas and
// parentheses are syntax and * is the wildcard; drop those characters.
function eventSearchFilter(search: string): string | null {
  const term = search
    .replace(/[,()*%\\"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!term) return null;
  return [
    `ghl_snapshot->>eventName.ilike.*${term}*`,
    `ghl_snapshot->>eventType.ilike.*${term}*`,
    `ghl_snapshot->planner->>name.ilike.*${term}*`,
  ].join(",");
}

// One page of the Events list, newest first, filtered and searched in the
// database so every event is reachable however many there are (webhook
// intake creates an event for each GHL inquiry — well over a thousand a
// year). "Past" is expired + archived. Search matches the event name, type
// and coordinator.
export async function listAdminEventsPage({
  filter,
  search,
  page,
  coordinator = null,
}: {
  filter: AdminEventStatusFilter;
  search: string;
  page: number;
  // When set, only this coordinator's events (list, total and tab counts
  // alike); managers pass null and see everything.
  coordinator?: CurrentCoordinator | null;
}): Promise<AdminEventListPage> {
  const supabase = createServiceRoleSupabaseClient();
  const searchFilter = eventSearchFilter(search);
  // Each .or() is its own filter and they AND together, so the scope and
  // the search can both apply.
  const scopeFilter = coordinator ? coordinatorScopeFilter(coordinator) : null;
  const from = (Math.max(page, 1) - 1) * EVENTS_PAGE_SIZE;

  const byStatus = <
    Q extends {
      eq(column: "status", value: EventRow["status"]): Q;
      in(column: "status", values: EventRow["status"][]): Q;
    },
  >(
    query: Q,
    key: AdminEventStatusFilter,
  ): Q =>
    key === "draft"
      ? query.eq("status", "draft")
      : key === "launched"
        ? query.eq("status", "launched")
        : key === "past"
          ? query.in("status", ["expired", "archived"])
          : query;

  const countFor = (key: AdminEventStatusFilter, withSearch: boolean) => {
    let query = byStatus(
      supabase.from("events").select("id", { count: "exact", head: true }),
      key,
    );
    if (scopeFilter) query = query.or(scopeFilter);
    if (withSearch && searchFilter) query = query.or(searchFilter);
    return query;
  };

  let list = byStatus(
    supabase
      .from("events")
      .select(LIST_COLUMNS)
      .order("created_at", { ascending: false })
      .range(from, from + EVENTS_PAGE_SIZE - 1),
    filter,
  );
  if (scopeFilter) list = list.or(scopeFilter);
  if (searchFilter) list = list.or(searchFilter);

  const tabs: AdminEventStatusFilter[] = ["all", "draft", "launched", "past"];
  const [listResult, matchingResult, ...tabResults] = await Promise.all([
    list,
    searchFilter ? countFor(filter, true) : Promise.resolve(null),
    ...tabs.map((key) => countFor(key, false)),
  ]);

  if (listResult.error) {
    throw new Error(`Unable to load admin events: ${listResult.error.message}`);
  }

  const counts = {} as Record<AdminEventStatusFilter, number>;
  tabs.forEach((key, index) => {
    const result = tabResults[index];
    if (result.error) {
      throw new Error(`Unable to count events: ${result.error.message}`);
    }
    counts[key] = result.count ?? 0;
  });

  if (matchingResult?.error) {
    throw new Error(`Unable to count events: ${matchingResult.error.message}`);
  }

  return {
    events: await toListItems((listResult.data ?? []) as EventListRow[]),
    total: matchingResult ? (matchingResult.count ?? 0) : counts[filter],
    counts,
  };
}

// Every launched event dated yesterday or later, or still running (a
// multi-day event whose last day hasn't passed) — the dashboard counts days
// out from these for Today, This week and the contract deadlines. Not
// capped: it's the bounded set of events still ahead, and the status index
// narrows it. Yesterday gives the day-out math room either side of
// midnight; the dashboard drops anything already past. Read in pages until
// the exact count is reached, since the API returns at most max-rows (1,000
// by default) per request.
export async function listUpcomingLaunchedEvents(): Promise<AdminEventListItem[]> {
  const supabase = createServiceRoleSupabaseClient();
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  const rows: EventListRow[] = [];
  let total = Number.POSITIVE_INFINITY;
  while (rows.length < total) {
    const { data, error, count } = await supabase
      .from("events")
      .select(LIST_COLUMNS, { count: "exact" })
      .eq("status", "launched")
      .or(
        `ghl_snapshot->>eventDate.gte.${yesterday},ghl_snapshot->>eventEndDate.gte.${yesterday}`,
      )
      // id breaks created_at ties so pages don't overlap or skip.
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .range(rows.length, rows.length + 999);

    if (error) {
      throw new Error(`Unable to load upcoming events: ${error.message}`);
    }
    const page = (data ?? []) as EventListRow[];
    if (count !== null) total = count;
    if (page.length === 0) break;
    rows.push(...page);
  }

  return toListItems(rows);
}

// Specific events as list items (the dashboard's vendor submissions, signed
// contracts and paused follow-ups can point at events outside the upcoming
// set).
export async function listAdminEventsByIds(
  eventIds: string[],
): Promise<AdminEventListItem[]> {
  const ids = [...new Set(eventIds.filter(Boolean))];
  if (ids.length === 0) return [];

  const supabase = createServiceRoleSupabaseClient();
  const results = await Promise.all(
    chunk(ids).map((idChunk) =>
      supabase.from("events").select(LIST_COLUMNS).in("id", idChunk),
    ),
  );

  const rows: EventListRow[] = [];
  for (const result of results) {
    if (result.error) {
      throw new Error(`Unable to load events: ${result.error.message}`);
    }
    rows.push(...((result.data ?? []) as EventListRow[]));
  }
  return toListItems(rows);
}

export type EventFlags = {
  eventId: string;
  inquirySource: InquirySource;
  expedited: boolean;
  // Last day of a multi-day event (app-only; GHL holds just the first day).
  eventEndDate: string | null;
};

// Portal-side flags for a set of GHL opportunities, one query — the
// Opportunities cards use it to badge expedited / phone-taken deals and to
// tell when a multi-day event is over.
export async function getEventFlagsByOpportunityIds(
  opportunityIds: string[],
): Promise<Map<string, EventFlags>> {
  const unique = [...new Set(opportunityIds.filter(Boolean))];
  if (unique.length === 0) return new Map();
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("events")
    .select(
      "id, ghl_opportunity_id, inquiry_source, expedited, event_end_date:ghl_snapshot->>eventEndDate",
    )
    .in("ghl_opportunity_id", unique);
  if (error) {
    throw new Error(`Unable to load event flags: ${error.message}`);
  }
  const rows = (data ?? []) as unknown as (Pick<
    EventRow,
    "id" | "ghl_opportunity_id" | "inquiry_source" | "expedited"
  > & { event_end_date: string | null })[];
  return new Map(
    rows
      .filter((row) => row.ghl_opportunity_id)
      .map((row) => [
        row.ghl_opportunity_id as string,
        {
          eventId: row.id,
          inquirySource: row.inquiry_source,
          expedited: row.expedited,
          eventEndDate: isIsoDate(row.event_end_date) ? row.event_end_date : null,
        },
      ]),
  );
}

export async function getAdminEventById(
  eventId: string,
): Promise<AdminEventDetail | null> {
  const supabase = createServiceRoleSupabaseClient();

  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load admin event: ${error.message}`);
  }

  return data ? mapEventRowToDetail(data) : null;
}

export async function listEventVendors(
  eventId: string,
): Promise<AdminEventVendor[]> {
  const supabase = createServiceRoleSupabaseClient();

  const { data, error } = await supabase
    .from("vendors")
    .select(
      "id, vendor_type, company_name, contact_name, email, phone, notes, metadata, created_at",
    )
    .eq("event_id", eventId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(`Unable to load event vendors: ${error.message}`);
  }

  return ((data ?? []) as Pick<
    VendorRow,
    | "id"
    | "vendor_type"
    | "company_name"
    | "contact_name"
    | "email"
    | "phone"
    | "notes"
    | "metadata"
    | "created_at"
  >[]).map(mapVendorRowToAdminVendor);
}

export async function listEventUploads(
  eventId: string,
): Promise<AdminEventUpload[]> {
  const supabase = createServiceRoleSupabaseClient();

  const { data, error } = await supabase
    .from("uploads")
    .select(
      "id, file_name, file_mime_type, file_size_bytes, storage_bucket, storage_path, status, uploaded_by, uploaded_at, metadata",
    )
    .eq("event_id", eventId)
    .order("uploaded_at", { ascending: false });

  if (error) {
    throw new Error(`Unable to load event uploads: ${error.message}`);
  }

  const uploads = ((data ?? []) as Pick<
    UploadRow,
    | "id"
    | "file_name"
    | "file_mime_type"
    | "file_size_bytes"
    | "storage_bucket"
    | "storage_path"
    | "status"
    | "uploaded_by"
    | "uploaded_at"
    | "metadata"
  >[]).map(mapUploadRowToAdminUpload);

  return Promise.all(
    uploads.map(async (upload) => ({
      ...upload,
      signedUrl: await createUploadSignedUrl(upload),
    })),
  );
}

export async function markEventVendorReviewed({
  eventId,
  reviewedBy,
  vendorId,
}: {
  eventId: string;
  reviewedBy: string | null;
  vendorId: string;
}): Promise<void> {
  const trimmedEventId = eventId.trim();
  const trimmedVendorId = vendorId.trim();

  if (!trimmedEventId) {
    throw new Error("Unable to review vendor submission: missing event ID");
  }

  if (!trimmedVendorId) {
    throw new Error("Unable to review vendor submission: missing vendor ID");
  }

  const supabase = createServiceRoleSupabaseClient();
  const { data: vendor, error: loadError } = await supabase
    .from("vendors")
    .select("id, metadata")
    .eq("id", trimmedVendorId)
    .eq("event_id", trimmedEventId)
    .maybeSingle();

  if (loadError) {
    throw new Error(`Unable to load vendor submission: ${loadError.message}`);
  }

  if (!vendor) {
    throw new Error("Unable to review vendor submission: vendor not found for event");
  }

  const metadata = buildReviewedVendorMetadata({
    existingMetadata: (vendor as Pick<VendorRow, "metadata">).metadata,
    reviewedBy,
  });

  const { error: updateError } = await supabase
    .from("vendors")
    .update({ metadata } as never)
    .eq("id", trimmedVendorId)
    .eq("event_id", trimmedEventId);

  if (updateError) {
    throw new Error(`Unable to review vendor submission: ${updateError.message}`);
  }
}

// Merges keys into an event's ghl_snapshot and returns the (pre-merge) event
// row so callers can follow up with a GHL writeback.
export async function mergeEventSnapshot(
  eventId: string,
  patch: Record<string, Json>,
): Promise<EventRow> {
  const supabase = createServiceRoleSupabaseClient();

  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load event for update: ${error.message}`);
  }

  if (!data) {
    throw new Error("Event not found");
  }

  const row = data as EventRow;
  const existing =
    row.ghl_snapshot &&
    typeof row.ghl_snapshot === "object" &&
    !Array.isArray(row.ghl_snapshot)
      ? (row.ghl_snapshot as Record<string, Json>)
      : {};

  const snapshot: Record<string, Json> = { ...existing, ...patch };

  const { error: updateError } = await supabase
    .from("events")
    .update({ ghl_snapshot: snapshot } as never)
    .eq("id", eventId);

  if (updateError) {
    throw new Error(`Unable to update event details: ${updateError.message}`);
  }

  return row;
}

// Saves the Event summary form in one shot: arrival time and meeting
// location stay app-only, while guest count and Value (admin-only; omit the
// key for coordinators) also mirror to the GHL opportunity in a single PUT. The
// GHL writeback is non-fatal — its outcome lands in integration_logs.
export async function updateEventSummary(
  eventId: string,
  details: {
    arrivalTime: string | null;
    meetingLocation: string | null;
    numberOfGuests: number | null;
    activityPassCount: number | null;
    numberOfParkingPasses: number | null;
    numberOfStorageBins: number | null;
    value?: number | null;
  },
): Promise<void> {
  const row = await mergeEventSnapshot(eventId, {
    arrivalTime: details.arrivalTime,
    meetingLocation: details.meetingLocation,
    numberOfGuests: details.numberOfGuests,
    activityPassCount: details.activityPassCount,
    numberOfParkingPasses: details.numberOfParkingPasses,
    numberOfStorageBins: details.numberOfStorageBins,
    ...(details.value !== undefined ? { value: details.value } : {}),
  });

  await writeOpportunityEventDetails(row, {
    numberOfGuests: details.numberOfGuests,
    activityPassCount: details.activityPassCount,
    numberOfParkingPasses: details.numberOfParkingPasses,
    numberOfStorageBins: details.numberOfStorageBins,
    ...(details.value !== undefined ? { monetaryValue: details.value } : {}),
  });
}

export type EventFacilitatorInput = {
  name: string | null;
  email: string | null;
  phone: string | null;
  // "Same as current contact": the facilitator is the event's primary
  // contact, so their details are resolved from the live GHL contact and the
  // name/email/phone inputs are ignored.
  sameAsContact?: boolean;
};

// Saves the event facilitator (the on-site contact for large corporate
// events) and mirrors it to GHL: the opportunity's facilitator_* custom
// fields plus an upserted, "facilitator"-tagged GHL contact so staff can
// message them from Conversations. The app is authoritative — GHL never
// writes these back. Both GHL calls are non-fatal; outcomes land in
// integration_logs. Status: "needs_review" for client submissions,
// "confirmed" for coordinator saves.
export async function saveEventFacilitator(
  eventId: string,
  facilitator: EventFacilitatorInput,
  status: "needs_review" | "confirmed",
): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to save facilitator: ${error.message}`);
  }

  if (!data) {
    throw new Error("Unable to save facilitator: event not found");
  }

  const row = data as EventRow;
  const existing = parseGhlSnapshot(row.ghl_snapshot).facilitator;
  const sameAsContact = facilitator.sameAsContact === true;

  let name = facilitator.name?.trim() || null;
  let email = facilitator.email?.trim() || null;
  let phone = facilitator.phone?.trim() || null;
  let ghlContactId: string | null;

  if (sameAsContact) {
    // The facilitator IS the primary contact: copy their live GHL details
    // (may resolve to nothing when GHL is unreachable — the flag still tells
    // coordinators who to talk to) and skip the tagged-contact upsert, since
    // their contact already exists and is linked to the opportunity.
    const contact = row.ghl_contact_id
      ? await fetchGhlContact(row.ghl_contact_id)
      : null;
    name = contact?.name ?? null;
    email = contact?.email ?? null;
    phone = contact?.phone ?? null;
    ghlContactId = row.ghl_contact_id;
  } else {
    // Don't carry over the primary contact's id from a previous
    // same-as-contact save — it isn't the facilitator's own contact.
    const previousContactId = existing?.sameAsContact
      ? null
      : (existing?.ghlContactId ?? null);

    ghlContactId =
      (await upsertFacilitatorContact({
        email,
        ghlLocationId: row.ghl_location_id,
        name,
        phone,
        portalEventId: eventId,
      })) ?? previousContactId;
  }

  await mergeEventSnapshot(eventId, {
    facilitator: { name, email, phone, status, ghlContactId, sameAsContact },
  });

  await writeOpportunityFacilitator(row, { name, email, phone });
}

// Coordinator "Mark reviewed" on a client-submitted facilitator: keeps the
// contact info, flips the status so the review highlight clears.
// Replaces the list of client portal cards hidden on this event. Unknown keys
// are dropped, so the stored list only ever holds cards the portal knows.
export async function setEventHiddenPortalCards(
  eventId: string,
  hidden: unknown,
): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const { error } = await supabase
    .from("events")
    .update({
      portal_hidden_cards: normalizeHiddenPortalCards(hidden),
    } as never)
    .eq("id", eventId);

  if (error) {
    throw new Error(`Unable to update client portal cards: ${error.message}`);
  }
}

export async function markEventFacilitatorConfirmed(
  eventId: string,
): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("events")
    .select("ghl_snapshot")
    .eq("id", eventId)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to review facilitator: ${error.message}`);
  }

  const facilitator = parseGhlSnapshot(
    (data as Pick<EventRow, "ghl_snapshot"> | null)?.ghl_snapshot ?? null,
  ).facilitator;

  if (!facilitator) {
    throw new Error("Unable to review facilitator: no facilitator on this event");
  }

  await mergeEventSnapshot(eventId, {
    facilitator: {
      name: facilitator.name ?? null,
      email: facilitator.email ?? null,
      phone: facilitator.phone ?? null,
      status: "confirmed",
      ghlContactId: facilitator.ghlContactId ?? null,
      sameAsContact: facilitator.sameAsContact === true,
    },
  });
}

// The name of the event's coordinator as the portal last synced it from
// GHL, or null. Reservations a coordinator saves take this name, since
// only managers choose a reservation's coordinator.
export async function getEventCoordinatorName(
  eventId: string,
): Promise<string | null> {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("events")
    .select("coordinator_name:ghl_snapshot->planner->>name")
    .eq("id", eventId)
    .maybeSingle();
  if (error) {
    throw new Error(`Unable to load the event's coordinator: ${error.message}`);
  }
  const name = (data as { coordinator_name?: string | null } | null)
    ?.coordinator_name;
  return name?.trim() ? name.trim() : null;
}

// Reassigns the event's coordinator. GHL stays the system of record (the coordinator
// is the opportunity's assigned user, re-read on every page sync), so the GHL
// writeback must succeed before the local snapshot updates — otherwise the
// next sync would silently revert the change. Events with no linked
// opportunity update locally only.
export async function updateEventCoordinator(
  eventId: string,
  ghlUserId: string,
  // Login email of the person reassigning, for the assignment email.
  assignedByEmail: string | null = null,
): Promise<void> {
  const users = await listGhlCoordinatorUsers();
  const coordinator = users.find((user) => user.id === ghlUserId);

  if (!coordinator) {
    throw new Error(
      "Unable to update coordinator: user is not a staff coordinator in GoHighLevel",
    );
  }

  const outcome = await assignOpportunityCoordinator(eventId, ghlUserId, {
    assignedByEmail,
  });

  if (!outcome.ok && !outcome.skipped) {
    throw new Error(
      `Unable to update coordinator in GoHighLevel: ${outcome.error ?? "Unknown GHL error"}`,
    );
  }

  await mergeEventSnapshot(eventId, {
    planner: {
      id: coordinator.id,
      name: coordinator.name,
      email: coordinator.email,
      phone: null,
    },
  });
}

// Permanently deletes an event: linked calendar blocks are removed, database
// rows cascade (checklist, vendors, uploads, schedule), and the GHL
// opportunity's Event Planning App ID field is blanked so the inquiry flow
// can re-run. Uploaded files stay in Supabase Storage.
export async function deleteAdminEvent(eventId: string): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();

  const { data, error } = await supabase
    .from("events")
    .select("id, ghl_location_id, ghl_opportunity_id, ghl_contact_id")
    .eq("id", eventId)
    .maybeSingle();

  if (error) {
    throw new Error(`Unable to load event for deletion: ${error.message}`);
  }

  const event = data as Pick<
    EventRow,
    "id" | "ghl_location_id" | "ghl_opportunity_id" | "ghl_contact_id"
  > | null;

  if (!event) {
    throw new Error("Event not found");
  }

  const { error: reservationError } = await supabase
    .from("reservations")
    .delete()
    .eq("event_id", eventId);

  if (reservationError) {
    throw new Error(
      `Unable to delete linked reservations: ${reservationError.message}`,
    );
  }

  const { error: deleteError } = await supabase
    .from("events")
    .delete()
    .eq("id", eventId);

  if (deleteError) {
    throw new Error(`Unable to delete event: ${deleteError.message}`);
  }

  // Outcome is logged to integration_logs; a GHL failure here must not undo
  // the deletion.
  await Promise.all([
    clearEventIdFromOpportunity(event),
    clearEventLinkFromContact(event),
  ]);
}

export async function markEventUploadReviewed({
  eventId,
  reviewedBy,
  uploadId,
}: {
  eventId: string;
  reviewedBy: string | null;
  uploadId: string;
}): Promise<void> {
  const trimmedEventId = eventId.trim();
  const trimmedUploadId = uploadId.trim();

  if (!trimmedEventId) {
    throw new Error("Unable to review upload: missing event ID");
  }

  if (!trimmedUploadId) {
    throw new Error("Unable to review upload: missing upload ID");
  }

  const supabase = createServiceRoleSupabaseClient();
  const { data: upload, error: loadError } = await supabase
    .from("uploads")
    .select("id, metadata")
    .eq("id", trimmedUploadId)
    .eq("event_id", trimmedEventId)
    .maybeSingle();

  if (loadError) {
    throw new Error(`Unable to load upload: ${loadError.message}`);
  }

  if (!upload) {
    throw new Error("Unable to review upload: upload not found for event");
  }

  const metadata = buildReviewedUploadMetadata({
    existingMetadata: (upload as Pick<UploadRow, "metadata">).metadata,
    reviewedBy,
  });

  const { error: updateError } = await supabase
    .from("uploads")
    .update({ metadata, status: "uploaded" } as never)
    .eq("id", trimmedUploadId)
    .eq("event_id", trimmedEventId);

  if (updateError) {
    throw new Error(`Unable to review upload: ${updateError.message}`);
  }
}

function mapEventRowToListItem({
  row,
  checklistReviewCount = 0,
  vendorReviewCount = 0,
}: {
  row: EventListRow;
  checklistReviewCount?: number;
  vendorReviewCount?: number;
}): AdminEventListItem {
  const snapshot = parseGhlSnapshot(row.ghl_snapshot);

  return {
    id: row.id,
    ghlEventRecordId: row.ghl_event_record_id,
    status: row.status,
    eventName: snapshot.eventName || "Untitled event",
    eventType: snapshot.eventType ?? null,
    eventDate: snapshot.eventDate ?? null,
    eventEndDate: normalizeEventEnd(snapshot.eventDate, snapshot.eventEndDate),
    coordinatorName: snapshot.planner?.name ?? null,
    coordinatorEmail: snapshot.planner?.email ?? null,
    coordinatorGhlUserId: snapshot.planner?.id ?? null,
    numberOfGuests: snapshot.numberOfGuests ?? null,
    clientPortalUrl: row.client_portal_url,
    launchedAt: row.launched_at,
    lastSyncedAt: row.last_synced_at,
    lastSyncStatus: row.last_sync_status,
    checklistReviewCount,
    vendorReviewCount,
    createdAt: row.created_at,
    inquirySource: row.inquiry_source,
    expedited: row.expedited,
  };
}

function mapEventRowToDetail(row: EventRow): AdminEventDetail {
  const snapshot = parseGhlSnapshot(row.ghl_snapshot);
  const salesforce = parseSalesforceInfo(
    row.ghl_snapshot && typeof row.ghl_snapshot === "object" && !Array.isArray(row.ghl_snapshot)
      ? (row.ghl_snapshot as Record<string, unknown>).salesforce
      : null,
  );

  return {
    ...mapEventRowToListItem({ row }),
    ghlContactId: row.ghl_contact_id,
    ghlOpportunityId: row.ghl_opportunity_id,
    sfOpportunityId: row.sf_opportunity_id ?? null,
    salesforce,
    hasPortalTokenHash: Boolean(row.client_portal_token_hash),
    publicExpiresAt: row.public_expires_at,
    expiredAt: row.expired_at,
    firstViewedAt: row.first_viewed_at,
    lastViewedAt: row.last_viewed_at,
    viewCount: row.view_count,
    lastSyncError: row.last_sync_error,
    updatedAt: row.updated_at,
    arrivalTime: snapshot.arrivalTime ?? null,
    meetingLocation: snapshot.meetingLocation ?? null,
    value: snapshot.value ?? null,
    activityPassCount: snapshot.activityPassCount ?? null,
    numberOfParkingPasses: snapshot.numberOfParkingPasses ?? null,
    numberOfStorageBins: snapshot.numberOfStorageBins ?? null,
    coordinatorPhone: snapshot.planner?.phone ?? null,
    proposalUrl: snapshot.links?.proposal ?? null,
    revisedProposalUrl: snapshot.links?.revisedProposal ?? null,
    contractUrl: snapshot.links?.contract ?? null,
    invoiceUrl: snapshot.links?.invoice ?? null,
    paymentUrl: snapshot.links?.payment ?? null,
    paymentStatus: snapshot.paymentStatus ?? null,
    facilitatorName: snapshot.facilitator?.name ?? null,
    facilitatorEmail: snapshot.facilitator?.email ?? null,
    facilitatorPhone: snapshot.facilitator?.phone ?? null,
    facilitatorStatus: snapshot.facilitator?.status ?? null,
    facilitatorSameAsContact: snapshot.facilitator?.sameAsContact === true,
    contactName: snapshot.contact?.name ?? null,
    contactEmail: snapshot.contact?.email ?? null,
    contactPhone: snapshot.contact?.phone ?? null,
    companyName: snapshot.companyName?.trim() || salesforce?.accountName || null,
    hiddenPortalCards: normalizeHiddenPortalCards(row.portal_hidden_cards),
    mealPlan: normalizeMealPlan(row.meal_plan),
  };
}

function mapVendorRowToAdminVendor(
  row: Pick<
    VendorRow,
    | "id"
    | "vendor_type"
    | "company_name"
    | "contact_name"
    | "email"
    | "phone"
    | "notes"
    | "metadata"
    | "created_at"
  >,
): AdminEventVendor {
  return {
    id: row.id,
    vendorType: row.vendor_type,
    companyName: row.company_name,
    contactName: row.contact_name,
    email: row.email,
    phone: row.phone,
    notes: row.notes,
    metadata: row.metadata,
    createdAt: row.created_at,
  };
}

function mapUploadRowToAdminUpload(
  row: Pick<
    UploadRow,
    | "id"
    | "file_name"
    | "file_mime_type"
    | "file_size_bytes"
    | "storage_bucket"
    | "storage_path"
    | "status"
    | "uploaded_by"
    | "uploaded_at"
    | "metadata"
  >,
): AdminEventUpload {
  return {
    id: row.id,
    fileName: row.file_name,
    fileMimeType: row.file_mime_type,
    fileSizeBytes: row.file_size_bytes,
    storageBucket: row.storage_bucket,
    storagePath: row.storage_path,
    status: row.status,
    uploadedBy: row.uploaded_by,
    uploadedAt: row.uploaded_at,
    metadata: row.metadata,
    signedUrl: null,
  };
}

async function createUploadSignedUrl(upload: AdminEventUpload): Promise<string | null> {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase.storage
    .from(upload.storageBucket)
    .createSignedUrl(upload.storagePath, 60 * 10);

  if (error) {
    console.error("Failed creating upload signed URL", error.message);
    return null;
  }

  return data.signedUrl;
}

export function parseGhlSnapshot(snapshot: Json): GhlEventSnapshot {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    return {};
  }

  const raw = snapshot as Record<string, Json | undefined>;
  const coordinator = raw.planner;

  return {
    eventName: getString(raw.eventName),
    eventType: getString(raw.eventType),
    companyName: getString(raw.companyName),
    eventDate: getString(raw.eventDate),
    eventEndDate: getString(raw.eventEndDate),
    arrivalTime: getString(raw.arrivalTime),
    meetingLocation: getString(raw.meetingLocation),
    value: getNumber(raw.value),
    numberOfGuests: getNumber(raw.numberOfGuests),
    activityPassCount: getNumber(raw.activityPassCount),
    numberOfParkingPasses: getNumber(raw.numberOfParkingPasses),
    numberOfStorageBins: getNumber(raw.numberOfStorageBins),
    planner:
      coordinator && typeof coordinator === "object" && !Array.isArray(coordinator)
        ? {
            id: getString((coordinator as Record<string, Json | undefined>).id),
            name: getString((coordinator as Record<string, Json | undefined>).name),
            email: getString((coordinator as Record<string, Json | undefined>).email),
            phone:
              getString((coordinator as Record<string, Json | undefined>).phone) ?? null,
          }
        : undefined,
    facilitator: parseFacilitator(raw.facilitator),
    contact:
      raw.contact && typeof raw.contact === "object" && !Array.isArray(raw.contact)
        ? {
            name: getString((raw.contact as Record<string, Json | undefined>).name),
            email: getString(
              (raw.contact as Record<string, Json | undefined>).email,
            ),
            phone:
              getString((raw.contact as Record<string, Json | undefined>).phone) ??
              null,
          }
        : undefined,
    links: parseLinks(raw.links),
    paymentStatus: getString(raw.paymentStatus),
  };
}

export function parseFacilitator(
  value: Json | undefined,
): GhlEventSnapshot["facilitator"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const facilitator = value as Record<string, Json | undefined>;

  return {
    name: getString(facilitator.name),
    email: getString(facilitator.email),
    phone: getString(facilitator.phone) ?? null,
    status: getString(facilitator.status),
    ghlContactId: getString(facilitator.ghlContactId) ?? null,
    sameAsContact: facilitator.sameAsContact === true,
  };
}

function parseLinks(value: Json | undefined): GhlEventSnapshot["links"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  const links = value as Record<string, Json | undefined>;

  return {
    proposal: getString(links.proposal),
    revisedProposal: getString(links.revisedProposal),
    contract: getString(links.contract),
    invoice: getString(links.invoice),
    payment: getString(links.payment),
  };
}

function getString(value: Json | undefined): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function getNumber(value: Json | undefined): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
