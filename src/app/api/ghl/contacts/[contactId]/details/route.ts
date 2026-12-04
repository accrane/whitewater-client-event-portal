import {
  calendarErrorResponse,
  requireStaffApiUser,
} from "@/lib/admin/calendar-api";
import { normalizeContactEdit } from "@/lib/ghl/contact-edit";
import { fetchGhlContact, updateGhlContactDetails } from "@/lib/ghl/contacts";

// Edit contact: GET reads the GHL contact's current name, email and phone
// (the form fills from it, not from a possibly stale card); POST writes
// them. Any staff login may fix a contact's details.

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ contactId: string }> },
) {
  try {
    await requireStaffApiUser();
    const { contactId } = await params;
    const contact = await fetchGhlContact(contactId);
    if (!contact) {
      return Response.json(
        { error: "Couldn't load this contact from GoHighLevel." },
        { status: 502 },
      );
    }
    return Response.json({ contact: contactFields(contact) });
  } catch (error) {
    return calendarErrorResponse(error);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ contactId: string }> },
) {
  try {
    const user = await requireStaffApiUser();
    const { contactId } = await params;
    const payload = (await request.json()) as Record<string, unknown>;
    const edit = normalizeContactEdit(payload);
    if (!edit.ok) return Response.json({ error: edit.error }, { status: 400 });

    const outcome = await updateGhlContactDetails({
      contactId,
      edit: edit.value,
      byEmail: user.email ?? null,
      portalEventId:
        typeof payload.eventId === "string" && payload.eventId.trim()
          ? payload.eventId.trim()
          : null,
    });
    if (!outcome.ok) return Response.json({ error: outcome.error }, { status: 502 });
    return Response.json({
      contact: outcome.contact ? contactFields(outcome.contact) : null,
    });
  } catch (error) {
    return calendarErrorResponse(error);
  }
}

function contactFields(contact: NonNullable<Awaited<ReturnType<typeof fetchGhlContact>>>) {
  return {
    name: contact.name,
    firstName: contact.firstName,
    lastName: contact.lastName,
    email: contact.email,
    phone: contact.phone,
  };
}
