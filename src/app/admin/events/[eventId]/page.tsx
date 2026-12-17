import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { after } from "next/server";

import { AdminShell } from "@/components/admin/admin-shell";
import { ClientCardToggles } from "@/components/admin/client-card-toggles";
import { EventTabs } from "@/components/admin/event-tabs";
import { MealPlanEditor } from "@/components/admin/meal-plan-editor";
import { ContactEditButton } from "@/components/admin/contact-edit-dialog";
import { SalesforceEventSection } from "@/components/admin/salesforce-event-section";
import { ContactConversationsButton } from "@/components/admin/contact-conversations";
import { FollowUpPauseButton } from "@/components/admin/follow-up-pause-button";
import { ContactNotesButton } from "@/components/admin/contact-notes";
import { ContactTasksButton } from "@/components/admin/contact-tasks";
import { CopyableValue } from "@/components/admin/copyable-value";
import {
  AddRoomBookingButton,
  DeleteBookingButton,
} from "@/components/admin/event-room-bookings";
import { DirtySaveButton } from "@/components/admin/dirty-save-button";
import { FlashBanner } from "@/components/admin/flash-banner";
import { ButtonLink, buttonClasses } from "@/components/ui/button";
import {
  contractPaymentLabel,
  contractStatusLabels,
  listEventContracts,
  retryPendingSignedContracts,
  syncEventContracts,
  syncProposalLinksFromContracts,
} from "@/lib/admin/contracts";
import { StatusBadge, type BadgeTone } from "@/components/ui/status-badge";
import {
  buildUploadReviewSummary,
  formatUploadFileSize,
  getUploadReviewClassName,
  isClientUploadNeedingReview,
} from "@/lib/admin/upload-review-presenters";
import {
  buildVendorReviewSummary,
  formatVendorReviewSourceLabel,
  getVendorReviewClassName,
  isClientSubmittedVendorNeedingReview,
} from "@/lib/admin/vendor-submission-presenters";
import { getEventChecklistSections } from "@/lib/admin/checklist-sections";
import type {
  ChecklistSectionStatus,
  EventChecklistSection,
} from "@/lib/checklist";
import {
  getAdminEventById,
  listEventUploads,
  listEventVendors,
  type AdminEventUpload,
  type AdminEventVendor,
} from "@/lib/admin/events";
import {
  buildPortalUrlForOrigin,
} from "@/lib/admin/portal-urls";
import { getUserRole } from "@/lib/admin/users";
import type { PortalCardKey } from "@/lib/portal-cards";
import {
  eventDayList,
  eventDayOptions,
  formatDayLabelWithYear,
  formatEventDates,
  formatVenueTimeRange,
  isEventDay,
  normalizeEventEnd,
  toIsoDate,
  venueDay,
  VENUE_TIME_ZONE,
} from "@/lib/dates/event-dates";
import { canAssignCoordinators } from "@/lib/admin/roles";
import {
  isPortalLinkExpired,
  PORTAL_LINK_GRACE_DAYS,
  portalLinkExpiresAt,
} from "@/lib/client/portal-expiry";
import { requireStaffUser } from "@/lib/admin/session";

import {
  listEventReservations,
  listRooms,
  type EventRoomReservation,
} from "@/lib/admin/room-calendar";
import { syncEventFromGhl } from "@/lib/ghl/event-sync";
import { listGhlCoordinatorUsers } from "@/lib/ghl/location-data";

import {
  deleteEventAction,
  resetPortalLinkAction,
  launchPortalAction,
  loadMealCatalogAction,
  reviewFacilitatorAction,
  reviewUploadAction,
  reviewVendorSubmissionAction,
  saveMealPlanAction,
  updateEventCoordinatorAction,
  updateEventDetailsAction,
  updateEventFacilitatorAction,
  updatePortalCardsAction,
  updateRoomBookingStatusAction,
} from "./actions";
import { EventDatesControl } from "./event-dates-dialog";

// Contracts out with the event's date on them that can still be edited.
const UNSIGNED_CONTRACT_STATUSES = new Set([
  "draft",
  "creating",
  "approval",
  "sent",
  "viewed",
]);

// 15-minute arrival-time choices, stored as the display label the client
// portal shows (e.g. "9:15 AM").
const ARRIVAL_TIME_OPTIONS = Array.from({ length: 24 * 4 }, (_, i) => {
  const hours = Math.floor(i / 4);
  const minutes = (i % 4) * 15;
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
});

const statusLabels = {
  draft: "Draft",
  launched: "Launched",
  expired: "Expired",
  archived: "Archived",
} as const;

const statusTones: Record<keyof typeof statusLabels, BadgeTone> = {
  draft: "warning",
  launched: "success",
  expired: "neutral",
  archived: "neutral",
};

const syncStatusLabels = {
  success: "Success",
  warning: "Warning",
  error: "Error",
} as const;

// One consolidated confirmation notice; the previous per-param banners could
// stack several tiles above the page content.
function getFlashMessage(params: {
  bookings?: string;
  checklist?: string;
  details?: string;
  facilitator?: string;
  inquiry?: string;
  launched?: string;
  linkReset?: string;
  coordinator?: string;
  upload?: string;
  vendor?: string;
}): string | null {
  if (params.inquiry === "phone") {
    return "Phone inquiry created: the GHL contact and opportunity are in New Inquiry and this draft event is linked to them. Hold rooms below to move the deal to Planning.";
  }
  if (params.inquiry === "backfilled") {
    return "Draft event created for the existing GHL opportunity and the event id written back to it.";
  }
  if (params.coordinator === "updated") {
    return "Coordinator updated. The GHL opportunity's assigned user was changed to match.";
  }
  if (params.bookings === "booked" || params.bookings === "held") {
    return `Room booking status updated to ${params.bookings}. The room calendar reflects the change immediately.`;
  }
  if (params.linkReset === "1") {
    return "Portal link reset. The old link no longer works; the new one is below and in the GHL opportunity's Portal Link field. Send it to the client through GoHighLevel.";
  }
  if (params.linkReset === "ghl") {
    return "Portal link reset. The old link no longer works, but the new one could not be written to GoHighLevel. Copy it from below and send it to the client.";
  }
  if (params.launched === "1") {
    return "Portal launch prepared. The secure URL is stored below and pushed to the GHL opportunity's Portal Link field. Client notification is still separate and should be handled through GoHighLevel.";
  }

  if (params.details === "1") {
    return "Event summary saved. Guest count and value were pushed to the GHL opportunity; arrival time and meeting location will show on the client portal.";
  }

  if (params.checklist === "applied") {
    return "Checklist template applied. Event-specific checklist items are now available for coordinator review.";
  }

  if (params.checklist === "updated") {
    return "Checklist item updated. The client portal will reflect the latest client-visible item details after launch.";
  }

  if (params.facilitator === "saved") {
    return "Facilitator saved. The contact info was pushed to the GHL opportunity's Facilitator fields and upserted as a tagged GHL contact.";
  }

  if (params.facilitator === "reviewed") {
    return "Facilitator marked reviewed. The contact info stays on the event and in GHL.";
  }

  if (params.vendor === "reviewed") {
    return "Vendor submission marked reviewed. This app did not sync the vendor back to GoHighLevel or notify the client.";
  }

  if (params.upload === "reviewed") {
    return "Upload marked reviewed. The file remains private in Supabase Storage; this app did not sync it to GoHighLevel or notify the client.";
  }

  return null;
}

type AdminEventDetailPageProps = {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{
    bookings?: string;
    checklist?: string;
    details?: string;
    facilitator?: string;
    inquiry?: string;
    // "open" arrives from Coordinator Steps with the launch box unfolded.
    launch?: string;
    launched?: string;
    linkReset?: string;
    coordinator?: string;
    rooms?: string;
    upload?: string;
    vendor?: string;
  }>;
};

export default async function AdminEventDetailPage({
  params,
  searchParams,
}: AdminEventDetailPageProps) {
  const staff = await requireStaffUser();
  const { user } = staff;

  const isAdmin = getUserRole(user) === "admin";
  const { eventId } = await params;
  const {
    bookings,
    checklist,
    details,
    facilitator,
    inquiry,
    launch: launchParam,
    launched,
    coordinator,
    rooms: roomsParam,
    upload,
    vendor,
  } = await searchParams;

  // Pull current opportunity data (Date of Interest, assigned coordinator,
  // contact, event type) from GHL before rendering; degrades quietly.
  await Promise.all([syncEventFromGhl(eventId), syncEventContracts(eventId)]);
  // After both: the GHL refresh can put an older proposal link back in the
  // snapshot, and signed proposals aren't re-synced above, so a failed
  // write for one would otherwise never retry. Cheap when nothing changed.
  await syncProposalLinksFromContracts(eventId).catch((error) =>
    console.error("Proposal link sync failed", eventId, error),
  );
  // Signed-contract steps that failed earlier (e.g. GHL was down) get another
  // try once the page is on its way.
  after(() => retryPendingSignedContracts({ eventId, limit: 5 }));

  const [
    event,
    checklistSections,
    vendors,
    uploads,
    rooms,
    roomReservations,
    ghlUsers,
    contracts,
  ] = await Promise.all([
    getAdminEventById(eventId),
    getEventChecklistSections(eventId),
    listEventVendors(eventId),
    listEventUploads(eventId),
    listRooms(),
    listEventReservations(eventId),
    listGhlCoordinatorUsers(),
    listEventContracts(eventId),
  ]);

  if (!event) {
    notFound();
  }

  const requestOrigin = getRequestOrigin(await headers());
  const portalUrl = buildPortalUrlForOrigin({
    origin: requestOrigin,
    portalUrl: event.clientPortalUrl,
  });

  const flashMessage = getFlashMessage({
    bookings,
    checklist,
    details,
    facilitator,
    inquiry,
    launched,
    coordinator,
    upload,
    vendor,
  });

  // Everything the dates dialog needs; it opens from the header date, the
  // Event summary, and the room bookings warning.
  const eventStart = toIsoDate(event.eventDate);
  const eventEnd = normalizeEventEnd(eventStart, event.eventEndDate);
  const datesProps = {
    eventId: event.id,
    startDate: eventStart,
    endDate: eventEnd,
    reservations: roomReservations.map((reservation) => ({
      id: reservation.id,
      roomId: reservation.room_id,
      roomName: reservation.rooms?.name ?? "Unknown room",
      roomColor: reservation.rooms?.color ?? "#94A3B8",
      status: reservation.status,
      start: reservation.start_datetime,
      end: reservation.end_datetime,
    })),
    rooms: rooms.map((room) => ({
      id: room.id,
      name: room.name,
      color: room.color,
    })),
    contracts: {
      unsigned: contracts.filter((contract) =>
        UNSIGNED_CONTRACT_STATUSES.has(contract.status),
      ).length,
      signed: contracts.filter((contract) => contract.status === "completed")
        .length,
    },
    linkedToGhl: Boolean(event.ghlOpportunityId),
  };
  const eventDayCount = eventDayList(eventStart, eventEnd).length;

  return (
    <AdminShell
      actions={<EventTabs current="details" eventId={event.id} event={event} />}
      backHref="/admin/events"
      backLabel="Back to events"
      description={
        <>
          <EventDatesControl trigger="header" {...datesProps} />
          {` · Sync: ${
            event.lastSyncStatus
              ? syncStatusLabels[event.lastSyncStatus]
              : "Not synced"
          }`}
        </>
      }
      meta={
        <>
          <StatusBadge tone={statusTones[event.status]}>
            {statusLabels[event.status]}
          </StatusBadge>
          {event.expedited ? (
            <StatusBadge tone="danger">Expedited</StatusBadge>
          ) : null}
          {event.inquirySource === "phone" ? (
            <StatusBadge tone="neutral">Phone inquiry</StatusBadge>
          ) : null}
          {event.inquirySource === "salesforce" ? (
            <StatusBadge tone="info">From Salesforce</StatusBadge>
          ) : null}
        </>
      }
      title={event.eventName}
      userEmail={user.email}
    >
      {flashMessage ? <FlashBanner>{flashMessage}</FlashBanner> : null}

      {event.salesforce && !event.ghlOpportunityId ? (
        <SalesforceEventSection info={event.salesforce} isManager={isAdmin} />
      ) : null}

      <div className="grid items-start gap-6 *:min-w-0 lg:grid-cols-2">
        <DetailSection id="event-summary" title="Event summary">
          <div className="grid gap-1 py-3 text-sm sm:grid-cols-3 sm:gap-4">
            <dt className="font-semibold text-slate-500">Dates</dt>
            <dd className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:col-span-2">
              <span className="text-slate-800">
                {formatEventDates(eventStart, eventEnd) || "Not set"}
                {eventDayCount > 1 ? ` · ${eventDayCount} days` : ""}
              </span>
              <EventDatesControl trigger="summary" {...datesProps} />
            </dd>
          </div>
          <DetailRow label="Event type" value={event.eventType} />
          <DetailRow label="Payment status" value={event.paymentStatus} />
          <div className="grid gap-1 py-3 text-sm sm:grid-cols-3 sm:gap-4">
            <dt className="font-semibold text-slate-500">Coordinator</dt>
            <dd className="space-y-0.5 sm:col-span-2">
              {/* Only managers reassign; coordinators see the name. */}
              {ghlUsers.length > 0 && canAssignCoordinators(staff.role) ? (
                <form
                  action={updateEventCoordinatorAction}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input name="eventId" type="hidden" value={event.id} />
                  <select
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                    defaultValue={event.coordinatorGhlUserId ?? ""}
                    name="ghlUserId"
                  >
                    {/* Shows the current coordinator when they aren't a pickable
                        staff coordinator (legacy snapshot without an id, or an
                        account admin assigned directly in GHL). */}
                    <option disabled value="">
                      {event.coordinatorName &&
                      !ghlUsers.some(
                        (ghlUser) => ghlUser.id === event.coordinatorGhlUserId,
                      )
                        ? `${event.coordinatorName} (current)`
                        : "Not assigned"}
                    </option>
                    {ghlUsers.map((ghlUser) => (
                      <option key={ghlUser.id} value={ghlUser.id}>
                        {ghlUser.name}
                      </option>
                    ))}
                  </select>
                  <DirtySaveButton>Update coordinator</DirtySaveButton>
                </form>
              ) : (
                <p className="text-slate-800">
                  {event.coordinatorName || "Not assigned"}
                </p>
              )}
              {event.coordinatorEmail ? (
                <p className="text-slate-600">{event.coordinatorEmail}</p>
              ) : null}
              {event.coordinatorPhone ? (
                <p className="text-slate-600">{event.coordinatorPhone}</p>
              ) : null}
            </dd>
          </div>
          <DetailRow copyable label="Portal URL" value={portalUrl} />
          <div className="grid gap-1 py-3 text-sm sm:grid-cols-3 sm:gap-4">
            <dt className="font-semibold text-slate-500">Contracts</dt>
            <dd className="space-y-1 sm:col-span-2">
              {contracts.length === 0 ? (
                <span className="text-slate-800">
                  None yet ·{" "}
                  <a
                    className="text-sky-700 underline underline-offset-2 hover:text-sky-900"
                    href={`/admin/events/${event.id}/contracts`}
                  >
                    create one
                  </a>
                </span>
              ) : (
                contracts.map((contract) => (
                  <p
                    className="flex flex-wrap items-center gap-2"
                    key={contract.id}
                  >
                    <span className="text-slate-800">{contract.name}</span>
                    <StatusBadge
                      tone={
                        contract.status === "completed"
                          ? "success"
                          : contract.status === "error" ||
                              contract.status === "declined" ||
                              contract.status === "rejected"
                            ? "danger"
                            : contract.status === "voided"
                              ? "neutral"
                              : "warning"
                      }
                    >
                      {contractStatusLabels[contract.status]}
                    </StatusBadge>
                    {contractPaymentLabel(contract) ? (
                      <span className="text-xs text-slate-500">
                        {contractPaymentLabel(contract)}
                      </span>
                    ) : null}
                    {/* PandaDoc needs a staff login, and it's where contracts
                        are approved, so only managers get the link:
                        coordinators may not approve their own. Customer View
                        is the customer's own public PandaDoc link (issued on
                        send): copy-only, because opening it counts as the
                        customer viewing the contract. */}
                    {isAdmin && contract.pandadocUrl ? (
                      <a
                        className="text-sky-700 underline underline-offset-2 hover:text-sky-900"
                        href={contract.pandadocUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        View in PandaDoc
                      </a>
                    ) : null}
                    {isAdmin && contract.pandadocUrl && contract.customerViewUrl ? (
                      <span aria-hidden="true" className="text-slate-300">
                        |
                      </span>
                    ) : null}
                    {contract.customerViewUrl ? (
                      <CopyableValue
                        label="Customer View"
                        value={contract.customerViewUrl}
                      />
                    ) : null}
                  </p>
                ))
              )}
            </dd>
          </div>
          <div className="py-4">
            <form action={updateEventDetailsAction} className="space-y-4">
              <input name="eventId" type="hidden" value={event.id} />
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="type-label text-slate-500">Arrival time</span>
                  <select
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                    defaultValue={event.arrivalTime ?? ""}
                    name="arrivalTime"
                  >
                    <option value="">Not set</option>
                    {event.arrivalTime &&
                    !ARRIVAL_TIME_OPTIONS.includes(event.arrivalTime) ? (
                      <option value={event.arrivalTime}>
                        {event.arrivalTime}
                      </option>
                    ) : null}
                    {ARRIVAL_TIME_OPTIONS.map((time) => (
                      <option key={time} value={time}>
                        {time}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="type-label text-slate-500">
                    Meeting location
                  </span>
                  <input
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                    defaultValue={event.meetingLocation ?? ""}
                    list="meeting-location-options"
                    name="meetingLocation"
                    placeholder="e.g. Big Drop, Main Entrance"
                    type="text"
                  />
                  <datalist id="meeting-location-options">
                    {rooms.map((room) => (
                      <option key={room.id} value={room.name} />
                    ))}
                  </datalist>
                </label>
                <label className="block">
                  <span className="type-label text-slate-500">
                    Number of guests
                  </span>
                  <input
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                    defaultValue={event.numberOfGuests ?? ""}
                    min="0"
                    name="numberOfGuests"
                    placeholder="Not set"
                    step="1"
                    type="number"
                  />
                </label>
                <label className="block">
                  <span className="type-label text-slate-500">
                    Activity Pass Count
                  </span>
                  <input
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                    defaultValue={event.activityPassCount ?? ""}
                    min="0"
                    name="activityPassCount"
                    placeholder="Not set"
                    step="1"
                    type="number"
                  />
                </label>
                <label className="block">
                  <span className="type-label text-slate-500">
                    Number of Parking Passes
                  </span>
                  <input
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                    defaultValue={event.numberOfParkingPasses ?? ""}
                    min="0"
                    name="numberOfParkingPasses"
                    placeholder="Not set"
                    step="1"
                    type="number"
                  />
                </label>
                <label className="block">
                  <span className="type-label text-slate-500">
                    Number of Storage Bins
                  </span>
                  <input
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
                    defaultValue={event.numberOfStorageBins ?? ""}
                    min="0"
                    name="numberOfStorageBins"
                    placeholder="Not set"
                    step="1"
                    type="number"
                  />
                </label>
                {isAdmin ? (
                  <label className="block">
                    <span className="type-label text-slate-500">
                      Value{" "}
                      <span className="font-normal text-slate-400">
                        (visible to managers only)
                      </span>
                    </span>
                    <div className="relative mt-1">
                      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-slate-500">
                        $
                      </span>
                      <input
                        className="w-full rounded-lg border border-slate-300 py-2 pr-3 pl-7 text-sm text-slate-800"
                        defaultValue={event.value ?? ""}
                        min="0"
                        name="value"
                        placeholder="0.00"
                        step="0.01"
                        type="number"
                      />
                    </div>
                    {contracts.some((contract) =>
                      [
                        "draft",
                        "approval",
                        "sent",
                        "viewed",
                        "completed",
                      ].includes(contract.status),
                    ) ? (
                      <span className="mt-1 block text-xs text-slate-500">
                        Kept equal to the event&apos;s contracts combined; edits
                        here are overwritten by the next contract change.
                      </span>
                    ) : null}
                  </label>
                ) : null}
              </div>
              <DirtySaveButton>Save details</DirtySaveButton>
            </form>
          </div>
        </DetailSection>

        <FacilitatorSection
          contactEmail={event.contactEmail}
          contactName={event.contactName}
          contactPhone={event.contactPhone}
          eventId={event.id}
          facilitatorEmail={event.facilitatorEmail}
          facilitatorName={event.facilitatorName}
          facilitatorPhone={event.facilitatorPhone}
          facilitatorSameAsContact={event.facilitatorSameAsContact}
          facilitatorStatus={event.facilitatorStatus}
          ghlContactId={event.ghlContactId}
          hiddenPortalCards={event.hiddenPortalCards}
        />
      </div>

      <RoomBookingsSection
        autoOpenBookings={roomsParam === "open"}
        datesProps={datesProps}
        eventStart={eventStart}
        eventEnd={eventEnd}
        eventId={event.id}
        eventName={event.eventName}
        coordinatorName={event.coordinatorName}
        reservations={roomReservations}
        rooms={rooms.map((room) => ({
          id: room.id,
          name: room.name,
          color: room.color,
          capacity: room.capacity,
        }))}
      />

      <div className="grid items-start gap-6 *:min-w-0 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-slate-950">Room layout</h2>
          <p className="mt-1 text-sm text-slate-600">
            How each room should be set up for this event.
          </p>
          <p className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-700">
            Nothing to fill in here yet. What this box collects is still being
            decided.
          </p>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 lg:col-span-2">
          <h2 className="text-lg font-semibold text-slate-950">
            Meal times and selections
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Plan the menu before the contract: add each meal with its time,
            then switch on catering items from the PandaDoc list. The client
            sees the meals and item names on their portal, never the prices.
          </p>
          <div className="mt-4">
            <MealPlanEditor
              defaultQuantity={event.numberOfGuests}
              eventId={event.id}
              loadCatalogAction={loadMealCatalogAction}
              plan={event.mealPlan}
              saveAction={saveMealPlanAction}
            />
          </div>
        </section>
      </div>

      <h2 className="pt-2 text-xl font-semibold text-slate-950">
        Client Event
      </h2>

      <ChecklistSummarySection
        eventId={event.id}
        sections={checklistSections}
      />

      <VendorSubmissionsSection eventId={event.id} vendors={vendors} />

      <UploadReviewSection eventId={event.id} uploads={uploads} />

      <section className="grid items-start gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <DetailSection collapsible title="Portal activity">
            <DetailRow
              label="Launched"
              value={formatNullableDateTime(event.launchedAt)}
            />
            <DetailRow
              label="Public expires"
              value={formatNullableDateTime(event.publicExpiresAt)}
            />
            <DetailRow
              label="Expired"
              value={formatNullableDateTime(event.expiredAt)}
            />
            <DetailRow
              label="First viewed"
              value={formatNullableDateTime(event.firstViewedAt)}
            />
            <DetailRow
              label="Last viewed"
              value={formatNullableDateTime(event.lastViewedAt)}
            />
            <DetailRow label="View count" value={String(event.viewCount)} />
          </DetailSection>

          <DetailSection collapsible title="GoHighLevel references">
            <DetailRow label="Event record ID" value={event.ghlEventRecordId} />
            <DetailRow label="Contact ID" value={event.ghlContactId} />
            <DetailRow label="Opportunity ID" value={event.ghlOpportunityId} />
            <DetailRow label="Proposal link" link value={event.proposalUrl} />
            <DetailRow label="Revised proposal link" link value={event.revisedProposalUrl} />
            <DetailRow label="Contract link" link value={event.contractUrl} />
            <DetailRow label="Invoice link" link value={event.invoiceUrl} />
            <DetailRow label="Payment link" link value={event.paymentUrl} />
          </DetailSection>

          <DetailSection collapsible title="Sync metadata">
            <DetailRow
              label="Last synced"
              value={formatNullableDateTime(event.lastSyncedAt)}
            />
            <DetailRow label="Last sync error" value={event.lastSyncError} />
            <DetailRow
              label="Created"
              value={formatNullableDateTime(event.createdAt)}
            />
            <DetailRow
              label="Updated"
              value={formatNullableDateTime(event.updatedAt)}
            />
          </DetailSection>

          <DetailSection
            collapsible
            id="launch"
            open={launchParam === "open"}
            title="Launch preview"
          >
            <DetailRow label="Launch readiness" value={getLaunchReadiness(event)} />
            <DetailRow
              label="Portal access prepared"
              value={
                event.hasPortalTokenHash || event.clientPortalUrl ? "Yes" : "No"
              }
            />
            <DetailRow
              label="Launched"
              value={formatNullableDateTime(event.launchedAt)}
            />
            <DetailRow
              label="Client notification"
              value="Not sent by this app. GoHighLevel remains responsible for client email/SMS after coordinator approval."
            />
            <DetailRow
              label="Next launch action"
              value={
                canShowLaunchForm(event)
                  ? "Use the gated launch action below to generate a secure URL. Client notification remains separate/GHL-owned."
                  : "No launch action is currently available for this event state."
              }
            />
            {canShowLaunchForm(event) ? (
              <div className="grid gap-3 py-3 text-sm sm:grid-cols-3 sm:gap-4">
                <dt className="font-semibold text-slate-500">Launch action</dt>
                <dd className="space-y-3 sm:col-span-2">
                  <p className="text-slate-700">
                    This prepares the client portal URL only. It does not text,
                    email, or update GoHighLevel.
                  </p>
                  <form action={launchPortalAction} className="space-y-3">
                    <input name="eventId" type="hidden" value={event.id} />
                    <label className="flex gap-2 text-sm text-slate-700">
                      <input
                        className="mt-1 h-4 w-4 rounded border-slate-300"
                        name="launchConfirmation"
                        required
                        type="checkbox"
                        value="coordinator-approved-launch"
                      />
                      <span>
                        Coordinator has reviewed this event and approves preparing the
                        portal link.
                      </span>
                    </label>
                    <button className={buttonClasses("primary")} type="submit">
                      Prepare portal launch
                    </button>
                  </form>
                </dd>
              </div>
            ) : null}
            {event.status === "launched" ? (
              <DetailRow
                label="Link expires"
                value={describePortalLinkExpiry(event)}
              />
            ) : null}
            {event.status === "launched" && staff.role === "admin" ? (
              <div className="grid gap-3 py-3 text-sm sm:grid-cols-3 sm:gap-4">
                <dt className="font-semibold text-slate-500">Reset link</dt>
                <dd className="space-y-3 sm:col-span-2">
                  <p className="text-slate-700">
                    Makes a new portal link and turns the old one off right
                    away, for a link that was forwarded or shared by mistake.
                    The new link goes to the GHL Portal Link field; send it to
                    the client through GoHighLevel.
                  </p>
                  <form action={resetPortalLinkAction} className="space-y-3">
                    <input name="eventId" type="hidden" value={event.id} />
                    <label className="flex gap-2 text-sm text-slate-700">
                      <input
                        className="mt-1 h-4 w-4 rounded border-slate-300"
                        name="resetConfirmation"
                        required
                        type="checkbox"
                        value="reset-portal-link-confirmed"
                      />
                      <span>
                        I understand the client&apos;s current link will stop
                        working.
                      </span>
                    </label>
                    <button className={buttonClasses("secondary")} type="submit">
                      Reset portal link
                    </button>
                  </form>
                </dd>
              </div>
            ) : null}
          </DetailSection>
        </div>

        {staff.role === "admin" ? (
        <section className="rounded-xl border border-red-200 bg-red-50/40 min-w-0 p-5">
          <h2 className="text-lg font-semibold text-red-700">Danger zone</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Deleting this event removes its checklist, vendors, upload records,
            schedule, and any linked calendar blocks, and clears the Event
            Planning App ID on the GHL opportunity so the inquiry flow can run
            again. This cannot be undone.
          </p>
          <form action={deleteEventAction} className="mt-4 space-y-3">
            <input name="eventId" type="hidden" value={event.id} />
            <label className="flex gap-2 text-sm text-slate-700">
              <input
                className="mt-1 h-4 w-4 rounded border-slate-300"
                name="deleteConfirmation"
                required
                type="checkbox"
                value="delete-event-confirmed"
              />
              <span>
                I understand this permanently deletes the event and its linked
                data.
              </span>
            </label>
            <button className={buttonClasses("destructive")} type="submit">
              Delete event
            </button>
          </form>
        </section>
        ) : null}
      </section>
    </AdminShell>
  );
}

type FacilitatorSectionProps = {
  contactEmail: string | null;
  contactName: string | null;
  contactPhone: string | null;
  eventId: string;
  facilitatorEmail: string | null;
  facilitatorName: string | null;
  facilitatorPhone: string | null;
  facilitatorSameAsContact: boolean;
  facilitatorStatus: string | null;
  ghlContactId: string | null;
  hiddenPortalCards: PortalCardKey[];
};

// The event's people: the primary contact who originally inquired (with the
// conversations drawer trigger) above a divider, then the client-named
// on-site facilitator. Facilitator saves push to the GHL opportunity's
// Facilitator fields and upsert a tagged GHL contact; client portal
// submissions land here as needs_review.
function FacilitatorSection({
  contactEmail,
  contactName,
  contactPhone,
  eventId,
  facilitatorEmail,
  facilitatorName,
  facilitatorPhone,
  facilitatorSameAsContact,
  facilitatorStatus,
  ghlContactId,
  hiddenPortalCards,
}: FacilitatorSectionProps) {
  const needsReview = facilitatorStatus === "needs_review";
  const hasFacilitator = Boolean(facilitatorName) || facilitatorSameAsContact;
  const contactDetails = [contactEmail, contactPhone]
    .filter(Boolean)
    .join(" · ");

  return (
    <section
      className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
      id="facilitator"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="type-label text-slate-500">Primary contact</p>
          <p className="mt-1 text-base font-semibold text-slate-950">
            {contactName ||
              (ghlContactId ? "Unnamed contact" : "No contact linked")}
          </p>
          {contactDetails ? (
            <p className="mt-0.5 text-sm text-slate-600">{contactDetails}</p>
          ) : null}
          {ghlContactId ? (
            <ContactEditButton contactId={ghlContactId} eventId={eventId} />
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {ghlContactId ? (
            <FollowUpPauseButton
              contactId={ghlContactId}
              contactName={contactName}
              eventId={eventId}
            />
          ) : null}
          <ContactConversationsButton
            contactId={ghlContactId}
            contactName={contactName}
            eventId={eventId}
          />
          <ContactNotesButton
            contactId={ghlContactId}
            contactName={contactName}
            eventId={eventId}
          />
          <ContactTasksButton
            contactId={ghlContactId}
            contactName={contactName}
            eventId={eventId}
          />
        </div>
      </div>

      <hr className="my-5 border-slate-200" />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-950">
          Event facilitator
        </h2>
        {needsReview ? (
          <StatusBadge tone="warning">Needs review</StatusBadge>
        ) : hasFacilitator ? (
          <StatusBadge tone="success">
            {facilitatorSameAsContact ? "Same as contact" : "On file"}
          </StatusBadge>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-slate-600">
        The on-site contact who runs the event for the client (common on large
        corporate events). Saved details sync to the GHL opportunity and a
        tagged GHL contact so staff can message them from Conversations.
      </p>

      {needsReview ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p>
            The client submitted this facilitator through the portal. Confirm
            the details look right, then mark it reviewed.
          </p>
          <form action={reviewFacilitatorAction}>
            <input name="eventId" type="hidden" value={eventId} />
            <button className={buttonClasses("secondary")} type="submit">
              Mark reviewed
            </button>
          </form>
        </div>
      ) : null}

      <form action={updateEventFacilitatorAction} className="mt-4 space-y-4">
        <input name="eventId" type="hidden" value={eventId} />
        <label className="peer flex items-center gap-2 text-sm text-slate-700">
          <input
            className="h-4 w-4 rounded border-slate-300"
            defaultChecked={facilitatorSameAsContact}
            name="sameAsContact"
            type="checkbox"
          />
          Same as the event&apos;s current contact (details are pulled from the
          GHL contact on save)
        </label>
        <div className="hidden rounded-lg bg-slate-50 p-3 text-sm text-slate-700 peer-has-checked:block">
          {facilitatorSameAsContact && facilitatorName
            ? [facilitatorName, facilitatorEmail, facilitatorPhone]
                .filter(Boolean)
                .join(" · ")
            : "The primary contact's name, email, and phone will be copied from GHL when you save."}
        </div>
        <div className="grid gap-3 peer-has-checked:hidden sm:grid-cols-3">
          <label className="block">
            <span className="type-label text-slate-500">Name</span>
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
              defaultValue={facilitatorName ?? ""}
              name="facilitatorName"
              placeholder="Not set"
              type="text"
            />
          </label>
          <label className="block">
            <span className="type-label text-slate-500">Email</span>
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
              defaultValue={facilitatorEmail ?? ""}
              name="facilitatorEmail"
              placeholder="Not set"
              type="email"
            />
          </label>
          <label className="block">
            <span className="type-label text-slate-500">Phone</span>
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800"
              defaultValue={facilitatorPhone ?? ""}
              name="facilitatorPhone"
              placeholder="Not set"
              type="text"
            />
          </label>
        </div>
        <DirtySaveButton>Save facilitator</DirtySaveButton>
      </form>

      <hr className="my-5 border-slate-200" />

      <h2 className="text-lg font-semibold text-slate-950">Client Card</h2>
      <p className="mt-1 text-sm text-slate-600">
        Choose which cards the client sees on their portal page. Each change
        saves as you click it.
      </p>
      <div className="mt-3">
        <ClientCardToggles
          eventId={eventId}
          hidden={hiddenPortalCards}
          saveAction={updatePortalCardsAction}
        />
      </div>
    </section>
  );
}

function RoomBookingsSection({
  autoOpenBookings = false,
  datesProps,
  eventStart,
  eventEnd,
  eventId,
  eventName,
  coordinatorName,
  reservations,
  rooms,
}: {
  autoOpenBookings?: boolean;
  datesProps: Omit<React.ComponentProps<typeof EventDatesControl>, "trigger">;
  eventStart: string | null;
  eventEnd: string | null;
  eventId: string;
  eventName: string;
  coordinatorName: string | null;
  reservations: EventRoomReservation[];
  rooms: { id: string; name: string; color: string; capacity: number | null }[];
}) {
  const heldCount = reservations.filter((r) => r.status === "held").length;
  const bookedCount = reservations.length - heldCount;
  const dayOptions = eventDayOptions(eventStart, eventEnd);
  const multiDay = dayOptions.length > 1;
  const dayOf = (reservation: EventRoomReservation) =>
    venueDay(reservation.start_datetime);
  // Rooms off the event's days: its date changed (here or in GHL) and they
  // weren't moved, or they're booked for a setup day on purpose.
  const offEvent = eventStart
    ? reservations.filter(
        (reservation) => !isEventDay(dayOf(reservation), eventStart, eventEnd),
      )
    : [];
  const offEventIds = new Set(offEvent.map((reservation) => reservation.id));

  // Multi-day events list rooms under each day (empty days too, so gaps
  // show), with anything off the event's days last.
  const groups: {
    key: string;
    label: string | null;
    reservations: EventRoomReservation[];
  }[] = multiDay
    ? [
        ...dayOptions.map((option) => ({
          key: option.day,
          label: option.label,
          reservations: reservations.filter(
            (reservation) => dayOf(reservation) === option.day,
          ),
        })),
        ...(offEvent.length > 0
          ? [{ key: "other", label: "Other dates", reservations: offEvent }]
          : []),
      ]
    : [{ key: "all", label: null, reservations }];

  return (
    <section
      className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
      id="room-bookings"
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">
            Room bookings
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Calendar reservations linked to this event. Held rooms book
            automatically at a contract&apos;s first payment, or when a signed
            contract is marked Paying by check. Add rooms and confirm holds as
            booked by hand here, or use the{" "}
            <a
              className="text-sky-700 underline underline-offset-2 hover:text-sky-900"
              href="/admin/calendar"
            >
              room calendar
            </a>{" "}
            for the full schedule view.
          </p>
        </div>
        <span className="flex items-center gap-3">
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            {reservations.length} booking{reservations.length === 1 ? "" : "s"}
          </span>
          <AddRoomBookingButton
            autoOpen={autoOpenBookings}
            eventDate={eventStart}
            eventEndDate={eventEnd}
            eventId={eventId}
            eventName={eventName}
            coordinatorName={coordinatorName}
            rooms={rooms}
          />
        </span>
      </div>

      {offEvent.length > 0 ? (
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="min-w-0 flex-1">
            {offEvent.length === 1
              ? "One room isn't"
              : `${offEvent.length} rooms aren't`}{" "}
            on the event&apos;s {multiDay ? "days" : "date"}. If the date
            changed (here or in GHL), move{" "}
            {offEvent.length === 1 ? "it" : "them"} to match.
          </p>
          <EventDatesControl trigger="rooms" {...datesProps} />
        </div>
      ) : null}

      {reservations.length > 0 ? (
        <div className="mt-5 space-y-4">
          {groups.map((group) => (
            <div key={group.key}>
              {group.label ? (
                <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-2">
                  <h3 className="type-label text-slate-500">{group.label}</h3>
                  {group.key !== "other" ? (
                    <AddRoomBookingButton
                      eventDate={eventStart}
                      eventEndDate={eventEnd}
                      eventId={eventId}
                      eventName={eventName}
                      coordinatorName={coordinatorName}
                      initialDays={[group.key]}
                      rooms={rooms}
                      variant="ghost"
                    />
                  ) : null}
                </div>
              ) : null}
              {group.reservations.length > 0 ? (
                <ul className="divide-y divide-slate-200">
                  {group.reservations.map((reservation) => (
                    <RoomBookingRow
                      eventId={eventId}
                      key={reservation.id}
                      offEvent={offEventIds.has(reservation.id)}
                      reservation={reservation}
                      showDay={!multiDay || group.key === "other"}
                    />
                  ))}
                </ul>
              ) : (
                <p className="py-3 text-sm text-slate-500">
                  No rooms this day.
                </p>
              )}
            </div>
          ))}
          {reservations.length > 1 ? (
            <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3">
              <span className="text-sm font-semibold text-slate-500">
                All bookings
              </span>
              <span className="ml-auto flex flex-wrap items-center gap-3">
                {heldCount > 0 ? (
                  <form action={updateRoomBookingStatusAction}>
                    <input name="eventId" type="hidden" value={eventId} />
                    <input name="status" type="hidden" value="booked" />
                    <button
                      className={buttonClasses("primary", "sm")}
                      type="submit"
                    >
                      Mark all booked
                    </button>
                  </form>
                ) : null}
                {bookedCount > 0 ? (
                  <form action={updateRoomBookingStatusAction}>
                    <input name="eventId" type="hidden" value={eventId} />
                    <input name="status" type="hidden" value="held" />
                    <button
                      className={buttonClasses("secondary", "sm")}
                      type="submit"
                    >
                      Revert all to held
                    </button>
                  </form>
                ) : null}
              </span>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mt-5 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5">
          <p className="text-sm text-slate-700">
            No room bookings are linked to this event yet. Use “Add room” above,
            or create a reservation on the room calendar with this event
            attached.
          </p>
        </div>
      )}
    </section>
  );
}

// One reservation in Room bookings. Times are the venue's, whatever zone the
// server renders in.
function RoomBookingRow({
  eventId,
  reservation,
  showDay,
  offEvent,
}: {
  eventId: string;
  reservation: EventRoomReservation;
  showDay: boolean;
  offEvent: boolean;
}) {
  const times = formatVenueTimeRange(
    reservation.start_datetime,
    reservation.end_datetime,
  );

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
      <span className="flex min-w-40 items-center gap-2 font-semibold text-slate-950">
        <span
          aria-hidden
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{
            backgroundColor: reservation.rooms?.color ?? "#94A3B8",
          }}
        />
        {reservation.rooms?.name ?? "Unknown room"}
      </span>
      <span className="text-slate-700">
        {showDay
          ? `${formatDayLabelWithYear(venueDay(reservation.start_datetime))} · ${times}`
          : times}
      </span>
      {reservation.title ? (
        <span className="text-slate-500">{reservation.title}</span>
      ) : null}
      <span className="ml-auto flex items-center gap-3">
        {offEvent ? (
          <StatusBadge tone="warning">Not an event day</StatusBadge>
        ) : null}
        <StatusBadge
          tone={reservation.status === "booked" ? "success" : "warning"}
        >
          {reservation.status === "booked" ? "Booked" : "Held"}
        </StatusBadge>
        <form action={updateRoomBookingStatusAction}>
          <input name="eventId" type="hidden" value={eventId} />
          <input name="reservationId" type="hidden" value={reservation.id} />
          <input
            name="status"
            type="hidden"
            value={reservation.status === "booked" ? "held" : "booked"}
          />
          <button
            className={buttonClasses(
              reservation.status === "booked" ? "secondary" : "primary",
              "sm",
            )}
            type="submit"
          >
            {reservation.status === "booked" ? "Revert to held" : "Mark booked"}
          </button>
        </form>
        <DeleteBookingButton reservationId={reservation.id} />
      </span>
    </li>
  );
}

const checklistSectionStatusLabels: Record<ChecklistSectionStatus, string> = {
  open: "Open for client",
  ready_for_review: "Ready for review",
  complete: "Complete",
};

const checklistSectionStatusTones: Record<ChecklistSectionStatus, BadgeTone> = {
  open: "neutral",
  ready_for_review: "warning",
  complete: "success",
};

// Read-only view of the checklist built on the Checklist tab: the same
// sections the client sees on their portal, with each one's status.
function ChecklistSummarySection({
  eventId,
  sections,
}: {
  eventId: string;
  sections: EventChecklistSection[];
}) {
  const reviewCount = sections.filter(
    (section) => section.status === "ready_for_review",
  ).length;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">Checklist</h2>
          <p className="mt-1 text-sm text-slate-600">
            The sections on the client&apos;s Action checklist. Apply the
            template, edit sections and set their status on the Checklist tab.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
            {sections.length} section{sections.length === 1 ? "" : "s"}
          </span>
          <ButtonLink
            href={`/admin/events/${eventId}/checklist`}
            variant="secondary"
          >
            {sections.length > 0 ? "Edit checklist" : "Set up checklist"}
          </ButtonLink>
        </div>
      </div>

      {reviewCount > 0 ? (
        <p className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-900">
          {reviewCount} section{reviewCount === 1 ? "" : "s"} marked ready by
          the client and waiting for your review.
        </p>
      ) : null}

      {sections.length > 0 ? (
        <ul className="mt-4 divide-y divide-slate-200">
          {sections.map((section) => (
            <li
              className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              key={section.id}
            >
              <span className="text-sm text-slate-800">{section.title}</span>
              <StatusBadge tone={checklistSectionStatusTones[section.status]}>
                {checklistSectionStatusLabels[section.status]}
              </StatusBadge>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-5 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5">
          <p className="text-sm text-slate-700">
            No checklist sections yet. Open the Checklist tab to apply the
            template or add sections.
          </p>
        </div>
      )}
    </section>
  );
}

function VendorSubmissionsSection({
  eventId,
  vendors,
}: {
  eventId: string;
  vendors: AdminEventVendor[];
}) {
  const reviewSummary = buildVendorReviewSummary(vendors);

  return (
    <section
      className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
      id="vendors"
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">
            Vendor submissions
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Review vendor details submitted through the client portal. This view
            is read-only for now; coordinator approval, editing, GHL writeback, and
            file uploads remain separate future workflows.
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
          {vendors.length} vendor{vendors.length === 1 ? "" : "s"}
        </span>
      </div>

      {vendors.length > 0 ? (
        <div
          className={
            reviewSummary.hasVendorsNeedingReview
              ? "mt-5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
              : "mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700"
          }
        >
          <p className="font-semibold">{reviewSummary.label}</p>
          {reviewSummary.hasVendorsNeedingReview ? (
            <p className="mt-1">
              Client-submitted vendors are highlighted below so coordinators can
              review before using them in final event materials.
            </p>
          ) : null}
        </div>
      ) : null}

      {vendors.length > 0 ? (
        <ul className="mt-5 grid gap-4 xl:grid-cols-2">
          {vendors.map((vendor) => (
            <li
              className={getVendorReviewClassName(vendor.metadata)}
              key={vendor.id}
            >
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-slate-950">
                  {vendor.companyName || vendor.contactName || "Unnamed vendor"}
                </h3>
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                  {formatVendorReviewSourceLabel(vendor.metadata)}
                </span>
              </div>
              <dl className="mt-4 grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
                <ChecklistMeta
                  label="Vendor type"
                  value={vendor.vendorType || "Not set"}
                />
                <ChecklistMeta
                  label="Contact"
                  value={vendor.contactName || "Not set"}
                />
                <ChecklistMeta
                  label="Email"
                  value={vendor.email || "Not set"}
                />
                <ChecklistMeta
                  label="Phone"
                  value={vendor.phone || "Not set"}
                />
                <ChecklistMeta
                  label="Submitted"
                  value={formatNullableDateTime(vendor.createdAt)}
                />
              </dl>
              {vendor.notes ? (
                <div className="mt-4 rounded-xl bg-white/70 p-3 text-sm text-slate-700 ring-1 ring-slate-200">
                  <p className="font-semibold text-slate-500">Notes</p>
                  <p className="mt-1 whitespace-pre-wrap">{vendor.notes}</p>
                </div>
              ) : null}
              {isClientSubmittedVendorNeedingReview(vendor) ? (
                <form action={reviewVendorSubmissionAction} className="mt-4">
                  <input name="eventId" type="hidden" value={eventId} />
                  <input name="vendorId" type="hidden" value={vendor.id} />
                  <button className={buttonClasses("primary")} type="submit">
                    Mark vendor reviewed
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-5 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5">
          <p className="text-sm text-slate-700">
            No vendor submissions are connected to this event yet. Client portal
            submissions will appear here automatically after launch.
          </p>
        </div>
      )}
    </section>
  );
}

function UploadReviewSection({
  eventId,
  uploads,
}: {
  eventId: string;
  uploads: AdminEventUpload[];
}) {
  const reviewSummary = buildUploadReviewSummary(uploads);

  return (
    <section
      className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
      id="uploads"
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">
            Upload review
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Review files submitted through the client portal. Download links are
            temporary signed URLs for coordinator review only.
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
          {uploads.length} upload{uploads.length === 1 ? "" : "s"}
        </span>
      </div>

      {uploads.length > 0 ? (
        <div
          className={
            reviewSummary.hasUploadsNeedingReview
              ? "mt-5 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
              : "mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700"
          }
        >
          <p className="font-semibold">{reviewSummary.label}</p>
          {reviewSummary.hasUploadsNeedingReview ? (
            <p className="mt-1">
              Client-submitted uploads are highlighted below. Review the file,
              then mark it reviewed when coordinator approval is done.
            </p>
          ) : null}
        </div>
      ) : null}

      {uploads.length > 0 ? (
        <ul className="mt-5 grid gap-4 xl:grid-cols-2">
          {uploads.map((upload) => (
            <li className={getUploadReviewClassName(upload)} key={upload.id}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="break-all text-base font-semibold text-slate-950">
                  {upload.fileName}
                </h3>
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200">
                  {isClientUploadNeedingReview(upload)
                    ? "Needs review"
                    : "Reviewed"}
                </span>
              </div>
              <dl className="mt-4 grid gap-3 text-sm text-slate-600 sm:grid-cols-2">
                <ChecklistMeta label="Type" value={upload.fileMimeType} />
                <ChecklistMeta
                  label="Size"
                  value={formatUploadFileSize(upload.fileSizeBytes)}
                />
                <ChecklistMeta label="Uploaded by" value={upload.uploadedBy} />
                <ChecklistMeta
                  label="Uploaded"
                  value={formatNullableDateTime(upload.uploadedAt)}
                />
              </dl>
              <div className="mt-4 flex flex-wrap gap-3">
                {upload.signedUrl ? (
                  <a
                    className={buttonClasses("secondary")}
                    href={upload.signedUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    Open signed download
                  </a>
                ) : (
                  <span className="rounded-full border border-amber-200 bg-amber-100 px-4 py-2 text-sm font-semibold text-amber-900">
                    Download unavailable
                  </span>
                )}
                {isClientUploadNeedingReview(upload) ? (
                  <form action={reviewUploadAction}>
                    <input name="eventId" type="hidden" value={eventId} />
                    <input name="uploadId" type="hidden" value={upload.id} />
                    <button className={buttonClasses("primary")} type="submit">
                      Mark upload reviewed
                    </button>
                  </form>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-5 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5">
          <p className="text-sm text-slate-700">
            No files are connected to this event yet. Client portal uploads will
            appear here automatically after launch.
          </p>
        </div>
      )}
    </section>
  );
}

type ChecklistMetaProps = {
  label: string;
  value: string;
};

function ChecklistMeta({ label, value }: ChecklistMetaProps) {
  return (
    <div>
      <dt className="font-semibold text-slate-500">{label}</dt>
      <dd className="mt-1 text-slate-800">{value}</dd>
    </div>
  );
}

type DetailSectionProps = {
  children: React.ReactNode;
  title: string;
  // Closed by default: only the title shows until the arrow is toggled.
  collapsible?: boolean;
  // Anchor for links from the Coordinator Steps tab.
  id?: string;
  // Starts a collapsible section unfolded.
  open?: boolean;
};

function DetailSection({
  children,
  title,
  collapsible,
  id,
  open,
}: DetailSectionProps) {
  if (collapsible) {
    return (
      <details
        className="group scroll-mt-20 rounded-xl border border-slate-200 bg-white"
        id={id}
        open={open}
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 sm:px-6 [&::-webkit-details-marker]:hidden">
          <h2 className="text-lg font-semibold text-slate-950">{title}</h2>
          <svg
            aria-hidden="true"
            className="h-5 w-5 shrink-0 text-slate-500 transition-transform group-open:rotate-180"
            fill="none"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            viewBox="0 0 24 24"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </summary>
        <dl className="divide-y divide-slate-200 border-t border-slate-200 px-5 pb-2 sm:px-6">
          {children}
        </dl>
      </details>
    );
  }

  return (
    <section
      className="scroll-mt-20 rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
      id={id}
    >
      <h2 className="text-lg font-semibold text-slate-950">{title}</h2>
      <dl className="mt-4 divide-y divide-slate-200">{children}</dl>
    </section>
  );
}

type DetailRowProps = {
  label: string;
  value: string | null;
  copyable?: boolean;
  link?: boolean;
};

function DetailRow({ label, value, copyable, link }: DetailRowProps) {
  return (
    <div className="grid gap-1 py-3 text-sm sm:grid-cols-3 sm:gap-4">
      <dt className="font-semibold text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-slate-800 sm:col-span-2">
        {copyable && value ? (
          <CopyableValue value={value} />
        ) : link && value ? (
          <a
            className="text-sky-700 underline underline-offset-2 hover:text-sky-900"
            href={value}
            rel="noreferrer"
            target="_blank"
          >
            {value}
          </a>
        ) : (
          value || "Not set"
        )}
      </dd>
    </div>
  );
}

function formatNullableDateTime(date: string | null): string {
  if (!date) {
    return "Not set";
  }

  return new Intl.DateTimeFormat("en-US", {
    timeZone: VENUE_TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(date));
}

function getLaunchReadiness(event: {
  clientPortalUrl: string | null;
  hasPortalTokenHash: boolean;
  status: keyof typeof statusLabels;
}): string {
  if (event.status === "launched") {
    return event.clientPortalUrl && event.hasPortalTokenHash
      ? "Launched with portal access prepared"
      : "Launched, but portal access values need review";
  }

  if (event.status === "draft") {
    return event.clientPortalUrl || event.hasPortalTokenHash
      ? "Draft with existing portal access values — review before launch"
      : "Draft and ready for future launch preparation";
  }

  return "Not launchable in current status";
}

function canShowLaunchForm(event: {
  clientPortalUrl: string | null;
  hasPortalTokenHash: boolean;
  status: keyof typeof statusLabels;
}): boolean {
  return (
    event.status === "draft" &&
    !event.clientPortalUrl &&
    !event.hasPortalTokenHash
  );
}

function getRequestOrigin(headersList: Headers): string {
  const forwardedHost = headersList
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  const host = forwardedHost || headersList.get("host")?.split(",")[0]?.trim();
  const forwardedProto = headersList
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const proto =
    forwardedProto || (host?.startsWith("localhost") ? "http" : "https");

  return host ? `${proto}://${host}` : "http://localhost:3000";
}

// "Link expires" row: the date-based cut-off from portal-expiry, or why
// there isn't one.
function describePortalLinkExpiry(event: {
  expiredAt: string | null;
  publicExpiresAt: string | null;
  eventDate: string | null;
  eventEndDate: string | null;
}): string {
  if (event.expiredAt) return "Turned off";
  const input = {
    expired_at: event.expiredAt,
    public_expires_at: event.publicExpiresAt,
    eventDate: toIsoDate(event.eventDate),
    eventEndDate: event.eventEndDate ? toIsoDate(event.eventEndDate) : null,
  };
  const at = portalLinkExpiresAt(input);
  if (isPortalLinkExpired(input)) return "Expired";
  if (!at) return "No event date yet, so it doesn't expire";
  // The cut-off is midnight UTC the day after the 30-day window; show the
  // last day it still works.
  const lastDay = new Date(new Date(at).getTime() - 86_400_000);
  return `Works through ${lastDay.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} (${PORTAL_LINK_GRACE_DAYS} days after the event)`;
}
