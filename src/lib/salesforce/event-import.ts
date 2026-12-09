// Rules for bringing booked Salesforce events into the portal (plan E1).
//
// An imported event is a draft portal event with inquiry_source
// "salesforce" and no GHL records: creating contacts or opportunities in GHL
// could start the inquiry workflows and email clients, so that is a separate,
// per-event step. What Salesforce knows goes into the event's snapshot: the
// usual fields (name, date, guests, contact, coordinator) plus a
// `salesforce` block shown on the event page.
//
// Import-free, so the rules are testable directly
// (tests/salesforce/event-import.test.mjs).

// The venue-local day (yyyy-MM-dd) an instant falls on. Same rule as
// venueDay in src/lib/dates/event-dates.ts (Whitewater is in Charlotte).
const venueDayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function venueDay(ms: number): string {
  return venueDayFormatter.format(new Date(ms));
}

export type SalesforceDocument = {
  uuid: string | null;
  name: string | null;
  status: string | null;
  total: number | null;
  dateCompleted: string | null;
};

// ghl_snapshot.salesforce on an imported event.
export type SalesforceEventInfo = {
  opportunityId: string;
  opportunityName: string | null;
  stage: string | null;
  won: boolean;
  owner: string | null;
  accountId: string | null;
  accountName: string | null;
  facility: string | null;
  adventures: string | null;
  rentalStart: string | null;
  rentalEnd: string | null;
  documents: SalesforceDocument[];
  refreshedAt: string;
};

export type SalesforceOpportunityRow = {
  sf_id: string;
  name: string | null;
  account_id: string | null;
  contact_id: string | null;
  stage_name: string | null;
  amount: number | null;
  event_date: string | null;
  head_count: number | null;
  opportunity_type: string | null;
  is_won: boolean | null;
  owner_name: string | null;
  raw: Record<string, unknown> | null;
};

export type SalesforceContactRow = {
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
};

export type SalesforceDocumentRow = {
  pandadoc_uuid: string | null;
  name: string | null;
  status: string | null;
  total: number | null;
  date_completed: string | null;
  is_deleted: boolean | null;
};

export type CoordinatorUser = { id: string; name: string; email: string | null };

// Won, and the event day is today or later (venue days, yyyy-MM-dd).
export function isImportableOpportunity(
  opportunity: Pick<SalesforceOpportunityRow, "is_won" | "event_date">,
  today: string,
): boolean {
  return Boolean(opportunity.is_won) && Boolean(opportunity.event_date) &&
    opportunity.event_date!.slice(0, 10) >= today;
}

// Salesforce names start with the date ("12.04.2026 Associate Staffing -
// Amanda Fahy"); the portal already shows the date.
export function salesforceEventName(
  name: string | null,
  accountName: string | null,
): string {
  const trimmed = (name ?? "")
    .replace(/^\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s*[-–—:]?\s*/, "")
    .trim();
  return trimmed || accountName?.trim() || "Salesforce event";
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

// Signed: a document the client signed (paid, waiting to pay, completed).
// Paid: PandaDoc recorded a payment. Voided and deleted documents count for
// nothing.
const SIGNED_STATUSES = new Set([
  "document.completed",
  "document.paid",
  "document.waiting_pay",
]);

export function salesforceContractState(
  documents: readonly Pick<SalesforceDocument, "status">[],
): { signed: boolean; paid: boolean } {
  return {
    signed: documents.some((doc) => SIGNED_STATUSES.has(doc.status ?? "")),
    paid: documents.some((doc) => doc.status === "document.paid"),
  };
}

// The GHL user whose name matches the Salesforce owner (case and spacing
// ignored). No match leaves the event unassigned for a manager to pick.
export function matchSalesforceOwner(
  ownerName: string | null,
  users: readonly CoordinatorUser[],
): CoordinatorUser | null {
  const key = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
  if (!ownerName?.trim()) return null;
  return users.find((user) => key(user.name) === key(ownerName)) ?? null;
}

// Old Salesforce spellings of facilities still on the picklist.
const FACILITY_ALIASES: Record<string, string> = {
  "the wharf": "wharf",
};

function facilityKey(value: string): string {
  const key = value.trim().replace(/\s+/g, " ").toLowerCase();
  return FACILITY_ALIASES[key] ?? key;
}

export type RoomOption = { id: string; name: string };

export type SalesforceRoomPlan = {
  // Rooms to book, in Salesforce's order, each once.
  rooms: RoomOption[];
  // Facility names no active portal room carries.
  unknown: string[];
  start: string;
  end: string;
};

// The portal rooms an imported event books: its Salesforce Facility Rental
// values (a multi-select, ";"-separated) matched to rooms by name, case and
// spacing ignored, for the Salesforce rental times. None without a facility
// or valid rental times.
export function planSalesforceRooms(
  info: Pick<SalesforceEventInfo, "facility" | "rentalStart" | "rentalEnd">,
  rooms: readonly RoomOption[],
): SalesforceRoomPlan | null {
  if (!info.facility || !info.rentalStart || !info.rentalEnd) return null;
  const startMs = Date.parse(info.rentalStart);
  const endMs = Date.parse(info.rentalEnd);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return null;
  }

  const byKey = new Map(rooms.map((room) => [facilityKey(room.name), room]));
  const planned: RoomOption[] = [];
  const unknown: string[] = [];
  for (const part of info.facility.split(";")) {
    if (!part.trim()) continue;
    const room = byKey.get(facilityKey(part));
    if (!room) {
      if (!unknown.includes(part.trim())) unknown.push(part.trim());
    } else if (!planned.some((entry) => entry.id === room.id)) {
      planned.push(room);
    }
  }
  if (!planned.length && !unknown.length) return null;
  return {
    rooms: planned,
    unknown,
    start: new Date(startMs).toISOString(),
    end: new Date(endMs).toISOString(),
  };
}

// The last venue day of the rental when it ends on a later day than the
// event date; otherwise none (a one-day event). An end at venue midnight
// belongs to the day before.
export function salesforceEndDay(
  eventDate: string,
  rentalEnd: string | null,
): string | null {
  if (!rentalEnd) return null;
  const endMs = Date.parse(rentalEnd);
  if (!Number.isFinite(endMs)) return null;
  const endDay = venueDay(endMs - 1);
  return endDay > eventDate ? endDay : null;
}

export function buildSalesforceInfo({
  opportunity,
  accountName,
  documents,
  now,
}: {
  opportunity: SalesforceOpportunityRow;
  accountName: string | null;
  documents: readonly SalesforceDocumentRow[];
  now: string;
}): SalesforceEventInfo {
  const raw = opportunity.raw ?? {};
  return {
    opportunityId: opportunity.sf_id,
    opportunityName: text(opportunity.name),
    stage: text(opportunity.stage_name),
    won: Boolean(opportunity.is_won),
    owner: text(opportunity.owner_name),
    accountId: opportunity.account_id,
    accountName: text(accountName),
    facility: text(raw.Facility_Rental__c),
    adventures: text(raw.Adventures__c),
    rentalStart: text(raw.Rental_Start__c),
    rentalEnd: text(raw.Rental_End__c),
    documents: documents
      .filter((doc) => !doc.is_deleted)
      .map((doc) => ({
        uuid: doc.pandadoc_uuid,
        name: text(doc.name),
        status: text(doc.status),
        total: typeof doc.total === "number" ? doc.total : null,
        dateCompleted: doc.date_completed,
      })),
    refreshedAt: now,
  };
}

// The whole snapshot for a newly imported event.
export function buildSalesforceEventSnapshot({
  opportunity,
  contact,
  accountName,
  documents,
  coordinator,
  now,
}: {
  opportunity: SalesforceOpportunityRow;
  contact: SalesforceContactRow | null;
  accountName: string | null;
  documents: readonly SalesforceDocumentRow[];
  coordinator: CoordinatorUser | null;
  now: string;
}): Record<string, unknown> {
  const info = buildSalesforceInfo({ opportunity, accountName, documents, now });
  const eventDate = opportunity.event_date?.slice(0, 10) ?? null;
  const endDay = eventDate ? salesforceEndDay(eventDate, info.rentalEnd) : null;
  const contactName = contact
    ? [contact.first_name, contact.last_name].map((part) => part?.trim()).filter(Boolean).join(" ")
    : "";
  const guests =
    typeof opportunity.head_count === "number" && opportunity.head_count > 0
      ? Math.round(opportunity.head_count)
      : null;
  const value =
    typeof opportunity.amount === "number" && opportunity.amount > 0
      ? opportunity.amount
      : null;

  return {
    eventName: salesforceEventName(opportunity.name, accountName),
    ...(opportunity.opportunity_type ? { eventType: opportunity.opportunity_type } : {}),
    ...(eventDate ? { eventDate } : {}),
    ...(endDay ? { eventEndDate: endDay } : {}),
    ...(guests ? { numberOfGuests: guests } : {}),
    ...(value ? { value } : {}),
    ...(coordinator
      ? {
          planner: {
            id: coordinator.id,
            name: coordinator.name,
            email: coordinator.email,
            phone: null,
          },
        }
      : {}),
    ...(contact
      ? {
          contact: {
            name: contactName || null,
            email: contact.email?.trim() || null,
            phone: contact.phone?.trim() || null,
          },
        }
      : {}),
    salesforce: info,
  };
}

// Reading the block back from a stored snapshot; anything malformed is null.
export function parseSalesforceInfo(value: unknown): SalesforceEventInfo | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const opportunityId = text(raw.opportunityId);
  if (!opportunityId) return null;
  const documents = Array.isArray(raw.documents)
    ? raw.documents
        .filter((doc): doc is Record<string, unknown> => Boolean(doc) && typeof doc === "object")
        .map((doc) => ({
          uuid: text(doc.uuid),
          name: text(doc.name),
          status: text(doc.status),
          total: typeof doc.total === "number" ? doc.total : null,
          dateCompleted: text(doc.dateCompleted),
        }))
    : [];
  return {
    opportunityId,
    opportunityName: text(raw.opportunityName),
    stage: text(raw.stage),
    won: raw.won === true,
    owner: text(raw.owner),
    accountId: text(raw.accountId),
    accountName: text(raw.accountName),
    facility: text(raw.facility),
    adventures: text(raw.adventures),
    rentalStart: text(raw.rentalStart),
    rentalEnd: text(raw.rentalEnd),
    documents,
    refreshedAt: text(raw.refreshedAt) ?? "",
  };
}

// PandaDoc's status, said plainly.
export function salesforceDocumentStatusLabel(status: string | null): string {
  switch (status) {
    case "document.paid":
      return "Paid";
    case "document.waiting_pay":
      return "Signed, payment due";
    case "document.completed":
      return "Signed";
    case "document.sent":
    case "document.viewed":
      return "Sent, not signed";
    case "document.waiting_approval":
      return "Waiting for approval";
    case "document.draft":
      return "Draft";
    case "document.voided":
      return "Voided";
    case "document.declined":
      return "Declined";
    default:
      return status?.replace(/^document\./, "").replace(/_/g, " ") || "Unknown";
  }
}
