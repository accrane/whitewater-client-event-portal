import { after } from "next/server";

import {
  calendarErrorResponse,
  requireStaffApiUser,
} from "@/lib/admin/calendar-api";
import { appConfig } from "@/lib/env";
import { fetchGhlContact, type GhlContactDnd } from "@/lib/ghl/contacts";
import {
  listContactConversations,
  sendConversationMessage,
} from "@/lib/ghl/conversations";
import type { EmailSender } from "@/lib/ghl/email-from";
import { htmlToText } from "@/lib/ghl/html-text";
import { listGhlUsers, type GhlUser } from "@/lib/ghl/location-data";
import { markContactRepliesSeen } from "@/lib/ghl/replies";
import { sanitizeEmailHtml } from "@/lib/html/sanitize";

// Conversations drawer backend, keyed by GHL contact id so the drawer works
// anywhere a contact appears (admin event page, opportunities board). GET
// loads the contact's full GHL conversation history plus the contact's Do
// Not Disturb state; POST sends a typed reply through GHL, refusing a
// channel the contact has DND on (the drawer hides it, but this is the
// backstop). Emails are sent from the signed-in person. Emails end with the GHL signature of the contact's assigned
// user unless the body says `includeSignature: false`; a contact with no
// assigned user gets none. An optional eventId in the POST body links the
// integration log row to a portal event when the drawer was opened from one.
// Opening the drawer (or replying) clears the pipeline's "New reply" flag for
// the contact. A panel that opens by itself (Contracts tab) loads with ?peek=1
// instead, which leaves the flag for ./seen to clear once it is used.

const NO_DND: GhlContactDnd = { all: false, sms: false, email: false };

function dndBlocks(dnd: GhlContactDnd, channel: "Email" | "SMS"): boolean {
  return channel === "SMS" ? dnd.sms : dnd.email;
}

function senderFor(email: string | null, ghlUsers: GhlUser[]): EmailSender | null {
  if (!email) return null;
  const match = ghlUsers.find(
    (candidate) => candidate.email?.toLowerCase() === email.toLowerCase(),
  );
  return { name: match?.name ?? null, email: match?.email ?? email };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ contactId: string }> },
) {
  try {
    await requireStaffApiUser();
    const { contactId } = await params;
    // Taken before asking GHL, so a reply that arrives while this loads
    // still counts as new.
    const readAt = new Date().toISOString();
    const [conversations, contact] = await Promise.all([
      listContactConversations(contactId),
      fetchGhlContact(contactId),
    ]);
    if (new URL(request.url).searchParams.get("peek") !== "1") {
      after(() => markContactRepliesSeen(contactId, readAt));
    }
    return Response.json({ conversations, dnd: contact?.dnd ?? NO_DND, readAt });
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
    const repliedAt = new Date().toISOString();

    const payload = (await request.json()) as {
      channel?: string;
      body?: string;
      // Email only: the formatting editor's HTML.
      html?: string;
      subject?: string;
      replyToEmailMessageId?: string;
      eventId?: string;
      opportunityId?: string;
      snippetNames?: unknown;
      includeSignature?: boolean;
    };
    const snippetNames = Array.isArray(payload.snippetNames)
      ? payload.snippetNames
          .filter((name): name is string => typeof name === "string" && name.trim() !== "")
          .map((name) => name.trim().slice(0, 200))
          .slice(0, 10)
      : [];

    const channel = payload.channel === "SMS" ? "SMS" : "Email";
    // An email from the formatting editor sends its cleaned HTML; its text
    // (for the empty check and the integration log) is read from that.
    const html =
      channel === "Email" && typeof payload.html === "string"
        ? sanitizeEmailHtml(payload.html)
        : "";
    const body = (html ? htmlToText(html) : (payload.body ?? "")).trim();

    if (!body) {
      return Response.json({ error: "Enter a message to send." }, { status: 400 });
    }

    const [contact, ghlUsers] = await Promise.all([
      fetchGhlContact(contactId),
      channel === "Email" ? listGhlUsers() : Promise.resolve([]),
    ]);
    // No contact means GHL couldn't be asked about Do Not Disturb; don't
    // risk messaging someone who opted out.
    if (!contact) {
      return Response.json(
        {
          error:
            "Couldn't check this contact's Do Not Disturb setting in GoHighLevel, so the message was not sent. Try again in a moment.",
        },
        { status: 503 },
      );
    }
    if (dndBlocks(contact.dnd, channel)) {
      return Response.json(
        {
          error: `This contact has Do Not Disturb for ${channel} in GoHighLevel, so the message was not sent.`,
        },
        { status: 409 },
      );
    }

    const outcome = await sendConversationMessage({
      contactId,
      channel,
      body,
      html: html || null,
      subject: payload.subject?.trim() || null,
      replyToEmailMessageId: payload.replyToEmailMessageId || null,
      // GHL signs with the contact's assigned user; with nobody assigned
      // there is no signature to add.
      includeSignature:
        payload.includeSignature !== false && Boolean(contact?.assignedTo),
      // The email comes from the person signed in, matched to their GHL
      // user by email for the name GHL knows them by.
      sender: senderFor(user.email ?? null, ghlUsers),
      ghlLocationId: appConfig.ghl.locationId || null,
      portalEventId: payload.eventId?.trim() || null,
      opportunityId:
        typeof payload.opportunityId === "string"
          ? payload.opportunityId.trim() || null
          : null,
      snippetNames,
    });

    if (!outcome.ok) {
      return Response.json({ error: outcome.error }, { status: 502 });
    }

    after(() => markContactRepliesSeen(contactId, repliedAt));
    return Response.json({ ok: true });
  } catch (error) {
    return calendarErrorResponse(error);
  }
}
