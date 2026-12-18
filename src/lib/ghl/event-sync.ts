import { fetchGhlContact } from "@/lib/ghl/contacts";
import { findFieldString } from "@/lib/ghl/field-values";
import { INQUIRY_FIELD_IDS } from "@/lib/ghl/inquiry-fields";
import { logIntegrationEvent } from "@/lib/ghl/integration-log";
import {
  fetchOpportunity,
  fetchOpportunityFieldIndex,
  listGhlUsers,
} from "@/lib/ghl/location-data";
import { buildSyncedSnapshot } from "@/lib/ghl/opportunity-snapshot";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { Database, Json } from "@/types/database";

type EventRow = Database["public"]["Tables"]["events"]["Row"];

// Refreshes an event's stored GHL snapshot from the live opportunity: event
// name, type, Date of Interest, contact id, and the coordinator (GHL assigned
// user — set when a coordinator picks an Event Coordinator on a reservation).
// Quiet by design: any GHL problem leaves the stored data untouched, so
// pages calling this on load keep rendering.
export async function syncEventFromGhl(eventId: string): Promise<void> {
  const supabase = createServiceRoleSupabaseClient();

  const { data, error } = await supabase
    .from("events")
    .select("*")
    .eq("id", eventId)
    .maybeSingle();

  const event = data as EventRow | null;
  if (error || !event?.ghl_opportunity_id) return;

  const [opportunity, fieldIndex, users] = await Promise.all([
    fetchOpportunity(event.ghl_opportunity_id),
    fetchOpportunityFieldIndex(),
    listGhlUsers(),
  ]);

  if (!opportunity) return;

  // The person who originally inquired — shown on the admin event page and
  // the anchor for the conversations drawer.
  const contact = opportunity.contactId
    ? await fetchGhlContact(opportunity.contactId)
    : null;

  const { snapshot, dateChanged, previousDate, eventDate } = buildSyncedSnapshot({
    existingSnapshot: event.ghl_snapshot,
    opportunity,
    fieldIndex,
    users,
    contact,
  });

  const { error: updateError } = await supabase
    .from("events")
    .update({
      ghl_snapshot: snapshot,
      ...(opportunity.contactId ? { ghl_contact_id: opportunity.contactId } : {}),
      last_synced_at: new Date().toISOString(),
      last_sync_status: "success",
      last_sync_error: null,
    } as never)
    .eq("id", eventId);

  if (updateError) {
    console.error("Failed storing synced GHL snapshot", updateError.message);
    return;
  }

  // The first fill of an empty date isn't news; a moved date is.
  if (dateChanged && previousDate) {
    await logIntegrationEvent({
      direction: "GHL_TO_PORTAL",
      eventType: "event_date_changed_in_ghl",
      ghlLocationId: event.ghl_location_id,
      portalEventId: eventId,
      status: "success",
      message: `Date of Interest changed in GHL from ${previousDate} to ${eventDate}; the event's dates followed. Its rooms were not moved.`,
      details: {
        ghl_opportunity_id: event.ghl_opportunity_id,
        from: previousDate,
        to: eventDate,
      },
    }).catch(() => undefined);
  }
}

// Stores a new inquiry event's company (the opportunity's Company/
// Organization Name, else the contact's company) so it shows on the Companies
// page straight away instead of after someone opens the event. Touches only
// ghl_snapshot.companyName, not the sync status the event-id write-back
// relies on. Quiet: on any GHL problem the next full sync fills it in.
export async function storeInquiryCompany(event: EventRow): Promise<void> {
  if (!event.ghl_opportunity_id) return;
  const opportunity = await fetchOpportunity(event.ghl_opportunity_id);
  if (!opportunity) return;

  let companyName = findFieldString(
    opportunity.customFields,
    INQUIRY_FIELD_IDS.companyName,
  );
  if (!companyName && opportunity.contactId) {
    companyName = (await fetchGhlContact(opportunity.contactId))?.companyName ?? null;
  }
  if (!companyName) return;

  const snapshot =
    event.ghl_snapshot &&
    typeof event.ghl_snapshot === "object" &&
    !Array.isArray(event.ghl_snapshot)
      ? (event.ghl_snapshot as Record<string, Json>)
      : {};
  const supabase = createServiceRoleSupabaseClient();
  const { error } = await supabase
    .from("events")
    .update({ ghl_snapshot: { ...snapshot, companyName } } as never)
    .eq("id", event.id);
  if (error) console.error("Failed storing the inquiry's company", error.message);
}
