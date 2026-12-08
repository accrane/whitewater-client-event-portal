import { buildEventStepsUrl } from "@/lib/admin/portal-urls";
import { appConfig } from "@/lib/env";
import { getGhlApiHeaders, ghlFetch } from "@/lib/ghl/client";
import { logIntegrationEvent } from "@/lib/ghl/integration-log";

// The GHL contact's **Event Link** field (key contact.event_link) holds the
// staff page of the contact's portal event, so GHL's own notifications to
// coordinators (Customer Replied and the like, which are contact triggers)
// can say "Open the event: {{contact.event_link}}". The field is created in
// GHL, not by the app (docs/ghl-custom-fields.md); until it exists every
// write is skipped quietly. A contact with several events holds the newest.

export const EVENT_LINK_FIELD_KEY = "contact.event_link";

type LinkTarget = {
  id: string;
  ghl_contact_id: string | null;
  ghl_location_id: string | null;
};

export type EventLinkOutcome =
  | { ok: true }
  | { ok: false; skipped: boolean; error: string };

// The field's id, looked up by key. Remembered for ten minutes, so a batch of
// writes costs one lookup; a missing field is looked up again next time.
let cachedFieldId: { id: string | null; at: number } | null = null;
const FIELD_ID_TTL_MS = 10 * 60 * 1000;

async function eventLinkFieldId(): Promise<string | null> {
  if (cachedFieldId?.id && Date.now() - cachedFieldId.at < FIELD_ID_TTL_MS) {
    return cachedFieldId.id;
  }
  const { accessToken, apiBaseUrl, locationId } = appConfig.ghl;
  if (!accessToken || !locationId) return null;
  try {
    const response = await ghlFetch(
      `${apiBaseUrl}/locations/${encodeURIComponent(locationId)}/customFields?model=contact`,
      { headers: getGhlApiHeaders(accessToken) },
    );
    if (!response.ok) return null;
    const data = (await response.json()) as {
      customFields?: { id?: string; fieldKey?: string }[];
    };
    const id =
      data.customFields?.find((field) => field.fieldKey === EVENT_LINK_FIELD_KEY)?.id ?? null;
    cachedFieldId = { id, at: Date.now() };
    return id;
  } catch (error) {
    console.error("GHL contact custom fields lookup failed", error);
    return null;
  }
}

async function putContactField(
  contactId: string,
  fieldId: string,
  value: string,
): Promise<string | null> {
  const { accessToken, apiBaseUrl } = appConfig.ghl;
  if (!accessToken) return "GHL_ACCESS_TOKEN is not configured";
  try {
    const response = await ghlFetch(
      `${apiBaseUrl}/contacts/${encodeURIComponent(contactId)}`,
      {
        method: "PUT",
        headers: getGhlApiHeaders(accessToken),
        body: JSON.stringify({ customFields: [{ id: fieldId, field_value: value }] }),
      },
    );
    if (response.ok) return null;
    const text = await response.text().catch(() => "");
    return `GHL contact update failed (${response.status})${text ? `: ${text.slice(0, 300)}` : ""}`;
  } catch (error) {
    return error instanceof Error ? error.message : "GHL contact update failed";
  }
}

// Writes the event's link to its contact. Never throws: the link is a
// convenience, and the event exists either way.
export async function writeEventLinkToContact(
  event: LinkTarget,
): Promise<EventLinkOutcome> {
  if (!event.ghl_contact_id) {
    return { ok: false, skipped: true, error: "Event has no GHL contact" };
  }
  const fieldId = await eventLinkFieldId();
  if (!fieldId) {
    return {
      ok: false,
      skipped: true,
      error: `GHL has no ${EVENT_LINK_FIELD_KEY} contact field yet`,
    };
  }

  const link = buildEventStepsUrl(appConfig.portalBaseUrl, event.id);
  const error = await putContactField(event.ghl_contact_id, fieldId, link);
  await logIntegrationEvent({
    direction: "PORTAL_TO_GHL",
    eventType: "contact_event_link_write",
    ghlLocationId: event.ghl_location_id,
    portalEventId: event.id,
    status: error ? "error" : "success",
    message: error
      ? "Failed writing the event link to the GHL contact."
      : "Event link written to the GHL contact.",
    details: { contact_id: event.ghl_contact_id, link, ...(error ? { error } : {}) },
  });
  return error ? { ok: false, skipped: false, error } : { ok: true };
}

// When an event is deleted: blanks the contact's Event Link, but only while
// it still points at this event (a newer event's link is left alone).
export async function clearEventLinkFromContact(
  event: LinkTarget,
): Promise<EventLinkOutcome> {
  const { accessToken, apiBaseUrl } = appConfig.ghl;
  if (!event.ghl_contact_id || !accessToken) {
    return { ok: false, skipped: true, error: "Event has no GHL contact" };
  }
  const fieldId = await eventLinkFieldId();
  if (!fieldId) {
    return { ok: false, skipped: true, error: "No Event Link field in GHL" };
  }

  let current: string | null = null;
  try {
    const response = await ghlFetch(
      `${apiBaseUrl}/contacts/${encodeURIComponent(event.ghl_contact_id)}`,
      { headers: getGhlApiHeaders(accessToken) },
    );
    if (!response.ok) {
      return { ok: false, skipped: false, error: `GHL contact read failed (${response.status})` };
    }
    const data = (await response.json()) as {
      contact?: { customFields?: { id?: string; value?: unknown }[] };
    };
    const value = data.contact?.customFields?.find((field) => field.id === fieldId)?.value;
    current = typeof value === "string" ? value : null;
  } catch (error) {
    return {
      ok: false,
      skipped: false,
      error: error instanceof Error ? error.message : "GHL contact read failed",
    };
  }

  if (current !== buildEventStepsUrl(appConfig.portalBaseUrl, event.id)) {
    return { ok: false, skipped: true, error: "The contact's link points elsewhere" };
  }

  const error = await putContactField(event.ghl_contact_id, fieldId, "");
  await logIntegrationEvent({
    direction: "PORTAL_TO_GHL",
    eventType: "contact_event_link_cleared",
    ghlLocationId: event.ghl_location_id,
    status: error ? "error" : "success",
    message: error
      ? "Failed clearing the deleted event's link from the GHL contact."
      : "Deleted event's link cleared from the GHL contact.",
    details: {
      deleted_portal_event_id: event.id,
      contact_id: event.ghl_contact_id,
      ...(error ? { error } : {}),
    },
  });
  return error ? { ok: false, skipped: false, error } : { ok: true };
}
