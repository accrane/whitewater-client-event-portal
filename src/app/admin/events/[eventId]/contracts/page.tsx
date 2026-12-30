import { notFound } from "next/navigation";

import { AdminShell } from "@/components/admin/admin-shell";
import { EventTabs } from "@/components/admin/event-tabs";
import { EventVendorRefresh } from "@/components/admin/event-vendor-refresh";
import { EmptyState } from "@/components/ui/empty-state";
import {
  getContractTemplateOptions,
  listEventContracts,
} from "@/lib/admin/contracts";
import { getAdminEventById } from "@/lib/admin/events";
import { getUserRole } from "@/lib/admin/users";
import { formatEventDayHeading } from "@/lib/dates";
import { eventDayList } from "@/lib/dates/event-dates";
import { requireStaffUser } from "@/lib/admin/session";

import { defaultContractName } from "@/lib/contracts/shared";
import { isSalesforceOnlyEvent } from "@/lib/salesforce/calendar-events";

import { ContractsManager } from "./contracts-manager";

type AdminContractsPageProps = {
  params: Promise<{ eventId: string }>;
};

// Contracts tab: every PandaDoc contract ever sent for the event (status,
// totals, links, archived PDF) plus the form to create the next one.
// Rendered from the database; open contracts (and the GHL snapshot the
// contract tokens use) are refreshed from PandaDoc and GHL once the page is
// showing (<EventVendorRefresh>), like the event page.
export default async function AdminContractsPage({
  params,
}: AdminContractsPageProps) {
  const staff = await requireStaffUser();
  const { user } = staff;
  const isAdmin = getUserRole(user) === "admin";

  const { eventId } = await params;
  const event = await getAdminEventById(eventId);

  if (!event) {
    notFound();
  }

  // A Salesforce event not yet in GHL: its contracts are in Salesforce (on
  // Event Details), and a PandaDoc contract here needs a GHL contact. The
  // tab is hidden; this covers the page's own address.
  if (isSalesforceOnlyEvent(event)) {
    return (
      <AdminShell
        actions={<EventTabs current="contracts" event={event} eventId={eventId} />}
        backHref="/admin/events"
        backLabel="Back to events"
        eyebrow="Contracts"
        title={event.eventName}
        userEmail={user.email}
      >
        <EmptyState
          description="This event was booked in Salesforce, and its contracts are listed on Event Details. New contracts can be made here once the event is moved into GoHighLevel."
          title="Contracts are in Salesforce"
        />
      </AdminShell>
    );
  }

  const [allContracts, templateOptions] = await Promise.all([
    listEventContracts(eventId, { withSignedUrls: true }),
    getContractTemplateOptions(),
  ]);
  // PandaDoc is where contracts are approved and coordinators may not
  // approve their own, so only managers get the staff PandaDoc link (left
  // out of the page entirely for coordinators, not just hidden).
  const contracts = isAdmin
    ? allContracts
    : allContracts.map((contract) => ({ ...contract, pandadocUrl: null }));

  const eventDay = formatEventDayHeading(event.eventDate);
  const defaultSectionTitle =
    eventDay && event.arrivalTime
      ? `${eventDay} - ${event.arrivalTime} arrival`
      : eventDay;
  // Every event day as a sub-heading suggestion; the first carries the
  // arrival time like the default does.
  const sectionSuggestions = eventDayList(event.eventDate, event.eventEndDate).map(
    (day, index) =>
      index === 0 ? defaultSectionTitle : formatEventDayHeading(day),
  );

  return (
    <AdminShell
      actions={<EventTabs current="contracts" eventId={eventId} event={event} />}
      backHref="/admin/events"
      backLabel="Back to events"
      description="Create PandaDoc contracts with line items and terms. Clients review and sign inside their portal; every contract stays here for the life of the event."
      eyebrow="Contracts"
      title={event.eventName}
      userEmail={user.email}
    >
      <EventVendorRefresh eventId={eventId} />
      <ContractsManager
        contacts={{
          name: event.contactName,
          email: event.contactEmail,
        }}
        ghlContactId={event.ghlContactId}
        contracts={contracts}
        defaultName={defaultContractName({
          eventDate: event.eventDate,
          eventName: event.eventName,
          contactName: event.contactName,
        })}
        defaultSectionTitle={defaultSectionTitle}
        eventId={eventId}
        sectionSuggestions={sectionSuggestions}
        eventName={event.eventName}
        portalLaunched={event.status === "launched"}
        templateOptions={templateOptions}
      />
    </AdminShell>
  );
}
