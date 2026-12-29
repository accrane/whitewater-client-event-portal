import { shiftedEventEnd, toIsoDate } from "@/lib/dates/event-dates";
import {
  findDateOfInterest,
  findFieldNumber,
  findFieldString,
} from "@/lib/ghl/field-values";
import { INQUIRY_FIELD_IDS } from "@/lib/ghl/inquiry-fields";
import type { GhlContactSummary } from "@/lib/ghl/contacts";
import type { GhlOpportunity, GhlUser } from "@/lib/ghl/location-data";
import type { Json } from "@/types/database";

// How a live GHL opportunity maps onto the event's stored ghl_snapshot
// (syncEventFromGhl in event-sync.ts does the reads and the write). Pure, so
// the mapping is tested directly: tests/ghl/opportunity-snapshot.test.mjs.

// Opportunity custom-field keys the sync reads (see docs/ghl-custom-fields.md).
export const OPPORTUNITY_SNAPSHOT_FIELD_KEYS = {
  dateOfInterest: "opportunity.date_of_interest",
  groupEventName: "opportunity.groupevent_name",
  inquiryType: "opportunity.inquiry_type",
  numberOfGuests: "opportunity.number_of_guests",
  activityPassCount: "opportunity.activity_pass_count",
  numberOfParkingPasses: "opportunity.number_of_parking_passes",
  numberOfStorageBins: "opportunity.number_of_storage_bins",
  proposalLink: "opportunity.proposal_link",
  revisedProposalLink: "opportunity.revised_proposal_link",
} as const;

const FIELD_KEYS = OPPORTUNITY_SNAPSHOT_FIELD_KEYS;

function asRecord(value: Json | undefined): Record<string, Json> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, Json>)
    : {};
}

export type SyncedSnapshot = {
  snapshot: Record<string, Json>;
  // The Date of Interest moved in GHL (also true on the first fill of an
  // empty date; previousDate tells them apart).
  dateChanged: boolean;
  previousDate: string | null;
  eventDate: string | null;
};

export function buildSyncedSnapshot(input: {
  existingSnapshot: Json | null | undefined;
  opportunity: Pick<
    GhlOpportunity,
    "name" | "assignedTo" | "monetaryValue" | "customFields"
  >;
  // GHL field key → field id for this location.
  fieldIndex: ReadonlyMap<string, string>;
  users: readonly GhlUser[];
  contact: Pick<GhlContactSummary, "name" | "email" | "phone" | "companyName"> | null;
}): SyncedSnapshot {
  const { opportunity, fieldIndex, users, contact } = input;
  const customFields = opportunity.customFields;
  const fieldId = (key: string) => fieldIndex.get(key) ?? "";

  const eventDate = findDateOfInterest(customFields, fieldId(FIELD_KEYS.dateOfInterest));
  const eventName = findFieldString(customFields, fieldId(FIELD_KEYS.groupEventName));
  const eventType = findFieldString(customFields, fieldId(FIELD_KEYS.inquiryType));
  const numberOfGuests = findFieldNumber(customFields, fieldId(FIELD_KEYS.numberOfGuests));
  const activityPassCount = findFieldNumber(
    customFields,
    fieldId(FIELD_KEYS.activityPassCount),
  );
  const numberOfParkingPasses = findFieldNumber(
    customFields,
    fieldId(FIELD_KEYS.numberOfParkingPasses),
  );
  const numberOfStorageBins = findFieldNumber(
    customFields,
    fieldId(FIELD_KEYS.numberOfStorageBins),
  );
  const proposalLink = findFieldString(customFields, fieldId(FIELD_KEYS.proposalLink));
  // Until someone creates Revised Proposal Link in GHL there's nothing to
  // read, so the link the contract sync stored stays put.
  const revisedProposalFieldId = fieldIndex.get(FIELD_KEYS.revisedProposalLink);
  const assignedUser = opportunity.assignedTo
    ? users.find((user) => user.id === opportunity.assignedTo)
    : undefined;

  // The inquiry form's Company/Organization Name; the contact's company when
  // the form left it blank.
  const companyName =
    findFieldString(customFields, INQUIRY_FIELD_IDS.companyName) ??
    contact?.companyName ??
    null;

  const existingSnapshot = asRecord(input.existingSnapshot ?? undefined);
  const existingLinks = asRecord(existingSnapshot.links);

  // A date changed in GHL itself: a multi-day event keeps its length. The
  // event's rooms stay put; the event page flags any that no longer sit on
  // the event's days.
  const previousDate = toIsoDate(
    typeof existingSnapshot.eventDate === "string"
      ? existingSnapshot.eventDate
      : null,
  );
  const dateChanged = eventDate !== null && eventDate !== previousDate;
  const previousEnd =
    typeof existingSnapshot.eventEndDate === "string"
      ? existingSnapshot.eventEndDate
      : null;

  const snapshot: Record<string, Json> = {
    ...existingSnapshot,
    ...(eventName || opportunity.name
      ? { eventName: (eventName ?? opportunity.name) as Json }
      : {}),
    ...(eventType ? { eventType } : {}),
    ...(companyName ? { companyName } : {}),
    ...(eventDate ? { eventDate } : {}),
    ...(dateChanged && eventDate
      ? { eventEndDate: shiftedEventEnd(previousDate, previousEnd, eventDate) }
      : {}),
    // GHL owns these: app edits write back to GHL, so the live opportunity
    // is authoritative here. GHL reports monetaryValue as 0 when unset (and the
    // app pushes 0 to clear it), so 0 renders as blank.
    value:
      opportunity.monetaryValue !== null && opportunity.monetaryValue > 0
        ? opportunity.monetaryValue
        : null,
    numberOfGuests,
    activityPassCount,
    numberOfParkingPasses,
    numberOfStorageBins,
    // The portal writes both proposal links from its contracts
    // (syncProposalLinksFromContracts) and GHL keeps them, so the live
    // fields are read back as they are — blanking one in GHL blanks it here
    // until the next contract sync writes it again.
    links: {
      ...existingLinks,
      proposal: proposalLink,
      ...(revisedProposalFieldId
        ? {
            revisedProposal: findFieldString(customFields, revisedProposalFieldId),
          }
        : {}),
    },
    ...(assignedUser
      ? {
          planner: {
            id: assignedUser.id,
            name: assignedUser.name,
            email: assignedUser.email,
            phone: null,
          },
        }
      : {}),
    ...(contact
      ? {
          contact: {
            name: contact.name,
            email: contact.email,
            phone: contact.phone,
          },
        }
      : {}),
  };
  // GHL just returned the opportunity, so it isn't missing (any more).
  delete snapshot.missingOpportunityId;

  return { snapshot, dateChanged, previousDate, eventDate };
}
