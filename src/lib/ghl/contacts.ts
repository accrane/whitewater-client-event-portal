import { appConfig } from "@/lib/env";
import { getGhlApiHeaders, ghlFetch } from "@/lib/ghl/client";
import {
  contactEditChanges,
  describeContactUpdateError,
  type ContactEdit,
} from "@/lib/ghl/contact-edit";
import { parseDnd, type GhlContactDnd } from "@/lib/ghl/contact-dnd";
import { setContactTag } from "@/lib/ghl/contact-tags";
import { logIntegrationEvent } from "@/lib/ghl/integration-log";

export type { GhlContactDnd };

// Reads one GHL contact's name/email/phone — used to fill the facilitator
// from the event's primary contact when "same as current contact" is picked,
// and by the conversations drawer for Do Not Disturb. Degrades to null when
// GHL is unconfigured or the lookup fails.
export type GhlContactSummary = {
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  companyName: string | null;
  // GHL user id the contact is assigned to (Contacts → Assigned To).
  assignedTo: string | null;
  dnd: GhlContactDnd;
};

export async function fetchGhlContact(
  contactId: string,
): Promise<GhlContactSummary | null> {
  const { accessToken, apiBaseUrl } = appConfig.ghl;
  if (!accessToken) return null;

  try {
    const response = await ghlFetch(
      `${apiBaseUrl}/contacts/${encodeURIComponent(contactId)}`,
      { headers: getGhlApiHeaders(accessToken) },
    );
    if (!response.ok) {
      console.error("GHL contact fetch failed", response.status);
      return null;
    }

    const data = (await response.json()) as {
      contact?: {
        contactName?: string;
        firstName?: string;
        lastName?: string;
        email?: string;
        phone?: string;
        companyName?: string;
        assignedTo?: string | null;
        dnd?: boolean;
        dndSettings?: Record<string, { status?: string } | undefined>;
      };
    };
    const contact = data.contact;
    if (!contact) return null;

    const name =
      contact.contactName?.trim() ||
      [contact.firstName, contact.lastName]
        .map((part) => part?.trim())
        .filter(Boolean)
        .join(" ");

    return {
      name: name || null,
      firstName: contact.firstName?.trim() || null,
      lastName: contact.lastName?.trim() || null,
      email: contact.email?.trim() || null,
      phone: contact.phone?.trim() || null,
      companyName: contact.companyName?.trim() || null,
      assignedTo: contact.assignedTo?.trim() || null,
      dnd: parseDnd(contact),
    };
  } catch (error) {
    console.error("GHL contact fetch failed", error);
    return null;
  }
}

// Upserts a GHL contact for an event's facilitator (dedupes by email/phone via
// GHL's own upsert endpoint) and tags it so sales can find and message
// facilitators from GHL Conversations and workflows. Returns the contact id,
// or null when GHL is unconfigured, the facilitator has no email or phone
// (GHL can't dedupe or message a contact without one), or the call fails —
// the app save is the primary action and must not roll back.
export const FACILITATOR_CONTACT_TAG = "facilitator";

export async function upsertFacilitatorContact({
  email,
  ghlLocationId,
  name,
  phone,
  portalEventId,
}: {
  email: string | null;
  ghlLocationId: string | null;
  name: string | null;
  phone: string | null;
  portalEventId: string;
}): Promise<string | null> {
  const { accessToken, apiBaseUrl, locationId } = appConfig.ghl;
  if (!accessToken || !locationId) return null;
  if (!email && !phone) return null;

  const trimmedName = (name ?? "").trim();
  const [firstName, ...rest] = trimmedName.split(/\s+/);
  const lastName = rest.join(" ");

  try {
    const response = await ghlFetch(`${apiBaseUrl}/contacts/upsert`, {
      method: "POST",
      headers: getGhlApiHeaders(accessToken),
      body: JSON.stringify({
        locationId,
        ...(firstName ? { firstName } : {}),
        ...(lastName ? { lastName } : {}),
        ...(email ? { email } : {}),
        ...(phone ? { phone } : {}),
        // No tags here: on an existing contact, upsert replaces the whole tag
        // list. The facilitator tag is added on its own below.
      }),
    });

    if (!response.ok) {
      const responseText = await response.text().catch(() => "");
      await logIntegrationEvent({
        direction: "PORTAL_TO_GHL",
        eventType: "facilitator_contact_upsert",
        ghlLocationId,
        portalEventId,
        status: "error",
        message: "Failed upserting the facilitator contact in GHL.",
        details: {
          error: `GHL responded ${response.status}: ${responseText.slice(0, 500)}`,
        },
      });
      return null;
    }

    const data = (await response.json()) as {
      contact?: { id?: string };
    };
    const contactId = data.contact?.id ?? null;

    // Added beside the contact's other tags. A failure only loses the label.
    const tagged = contactId
      ? await setContactTag(contactId, FACILITATOR_CONTACT_TAG, true)
      : null;
    if (tagged && !tagged.ok) {
      await logIntegrationEvent({
        direction: "PORTAL_TO_GHL",
        eventType: "facilitator_contact_tag",
        ghlLocationId,
        portalEventId,
        status: "error",
        message: `Could not add the ${FACILITATOR_CONTACT_TAG} tag to the facilitator contact.`,
        details: { ghl_contact_id: contactId, error: tagged.error },
      });
    }

    await logIntegrationEvent({
      direction: "PORTAL_TO_GHL",
      eventType: "facilitator_contact_upsert",
      ghlLocationId,
      portalEventId,
      status: "success",
      message: "Facilitator contact upserted in GHL.",
      details: { ghl_contact_id: contactId, facilitator_name: trimmedName || null },
    });

    return contactId;
  } catch (error) {
    console.error("GHL facilitator contact upsert failed", error);
    return null;
  }
}

// Sets the contact-level Assigned To (the owner GHL's Contacts list and
// contact-owner workflow steps read) to a GHL user. Every coordinator
// assignment in the portal calls this alongside the opportunity write so the
// two never disagree. Needs the integration's contacts write scope.
export async function assignContactUser(
  contactId: string,
  ghlUserId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { accessToken, apiBaseUrl } = appConfig.ghl;
  if (!accessToken) return { ok: false, error: "GHL_ACCESS_TOKEN is not configured" };

  try {
    const response = await ghlFetch(
      `${apiBaseUrl}/contacts/${encodeURIComponent(contactId)}`,
      {
        method: "PUT",
        headers: getGhlApiHeaders(accessToken),
        body: JSON.stringify({ assignedTo: ghlUserId }),
      },
    );
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      return {
        ok: false,
        error:
          response.status === 401
            ? "GHL rejected the contact assignment: the integration token is missing the contacts write scope."
            : `GHL responded ${response.status}: ${text.slice(0, 200)}`,
      };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "GHL contact assignment failed",
    };
  }
}

// "Edit contact" from an Opportunities card or the event page: writes name,
// email and phone to the GHL contact. Reads the contact first so the log
// records what changed.
export async function updateGhlContactDetails({
  contactId,
  edit,
  byEmail,
  portalEventId,
}: {
  contactId: string;
  edit: ContactEdit;
  byEmail: string | null;
  portalEventId: string | null;
}): Promise<{ ok: true; contact: GhlContactSummary | null } | { ok: false; error: string }> {
  const { accessToken, apiBaseUrl, locationId } = appConfig.ghl;
  if (!accessToken) return { ok: false, error: "GHL_ACCESS_TOKEN is not configured" };

  const before = await fetchGhlContact(contactId);
  const changes = contactEditChanges(before, edit);
  if (Object.keys(changes).length === 0) return { ok: true, contact: before };

  let error: string | null = null;
  try {
    const response = await ghlFetch(
      `${apiBaseUrl}/contacts/${encodeURIComponent(contactId)}`,
      {
        method: "PUT",
        headers: getGhlApiHeaders(accessToken),
        // An empty email or phone is left out, not cleared: clearing isn't
        // something this form offers (do it in GHL).
        body: JSON.stringify({
          firstName: edit.firstName,
          lastName: edit.lastName,
          ...(edit.email ? { email: edit.email } : {}),
          ...(edit.phone ? { phone: edit.phone } : {}),
        }),
      },
    );
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      error = describeContactUpdateError(response.status, text);
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : "GHL contact update failed";
  }

  await logIntegrationEvent({
    direction: "PORTAL_TO_GHL",
    eventType: "contact_update",
    ghlLocationId: locationId ?? null,
    portalEventId,
    status: error ? "error" : "success",
    message: error
      ? "Failed updating the GHL contact's details."
      : "Updated the GHL contact's details.",
    details: { contact_id: contactId, by: byEmail, changes, ...(error ? { error } : {}) },
  });

  if (error) return { ok: false, error };
  return { ok: true, contact: await fetchGhlContact(contactId) };
}

// Do Not Disturb for many contacts at once, for the Opportunities board's
// "Do not contact" badge: one contact search per 100 ids (GHL's search takes
// an id list), never a call per card. Contacts missing from the result, and
// every contact when GHL fails, are simply absent: the card shows no badge,
// and the conversations drawer still checks before sending.
const DND_LOOKUP_CHUNK = 100;

export async function fetchContactsDnd(
  contactIds: string[],
): Promise<Map<string, GhlContactDnd>> {
  const result = new Map<string, GhlContactDnd>();
  const { accessToken, apiBaseUrl, locationId } = appConfig.ghl;
  const ids = [...new Set(contactIds)];
  if (!accessToken || !locationId || ids.length === 0) return result;

  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += DND_LOOKUP_CHUNK) {
    chunks.push(ids.slice(i, i + DND_LOOKUP_CHUNK));
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const response = await ghlFetch(`${apiBaseUrl}/contacts/search`, {
          method: "POST",
          headers: getGhlApiHeaders(accessToken),
          body: JSON.stringify({
            locationId,
            pageLimit: DND_LOOKUP_CHUNK,
            filters: [{ field: "id", operator: "eq", value: chunk }],
          }),
        });
        if (!response.ok) {
          console.error("GHL contact DND lookup failed", response.status);
          return;
        }
        const data = (await response.json()) as {
          contacts?: {
            id?: string;
            dnd?: boolean;
            dndSettings?: Record<string, { status?: string } | undefined>;
          }[];
        };
        for (const contact of data.contacts ?? []) {
          if (contact.id) result.set(contact.id, parseDnd(contact));
        }
      } catch (error) {
        console.error("GHL contact DND lookup failed", error);
      }
    }),
  );
  return result;
}
