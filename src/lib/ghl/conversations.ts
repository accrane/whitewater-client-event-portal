import "server-only";

import { appConfig } from "@/lib/env";
import { getGhlApiHeaders, ghlFetch } from "@/lib/ghl/client";
import { setContactTag } from "@/lib/ghl/contact-tags";
import { formatEmailFrom, type EmailSender } from "@/lib/ghl/email-from";
import {
  COORDINATOR_INTRO_TAG,
  hasCoordinatorIntroSnippet,
} from "@/lib/ghl/coordinator-intro";
import {
  htmlToText,
  linkifyHtml,
  stripQuotedReply,
  textFromMaybeHtml,
  textToEmailHtml,
  wrapEmailBody,
} from "@/lib/ghl/html-text";
import { logIntegrationEvent } from "@/lib/ghl/integration-log";
import { moveOpportunityToProposalSent } from "@/lib/ghl/opportunity-sync";
import { hasProposalSnippet } from "@/lib/ghl/proposal-sent";
import { appendEmailSignature } from "@/lib/ghl/snippet-merge-tags";
import { messageDisplayHtml, sanitizeEmailHtml } from "@/lib/html/sanitize";

// GHL Conversations API (message history + replies) for the admin event
// page's conversations drawer. Conversations live per GHL contact, so the
// event's primary contact id is the anchor. The Conversations endpoints use
// their own API version header.
const CONVERSATIONS_API_VERSION = "2021-04-15";

// Real correspondence only — GHL conversations also carry activity noise
// (TYPE_ACTIVITY_OPPORTUNITY, TYPE_ACTIVITY_CONTACT, ...) that coordinators
// don't need in a message thread.
const DISPLAYABLE_MESSAGE_TYPES = new Set([
  "TYPE_EMAIL",
  "TYPE_SMS",
  "TYPE_LIVE_CHAT",
  "TYPE_WHATSAPP",
  "TYPE_FACEBOOK",
  "TYPE_INSTAGRAM",
  "TYPE_GMB",
  "TYPE_CUSTOM_EMAIL",
  "TYPE_CUSTOM_SMS",
]);

export type GhlConversationMessage = {
  id: string;
  direction: "inbound" | "outbound";
  messageType: string;
  // Plain text, line breaks kept.
  body: string;
  // An email's formatting (paragraphs, lists, bold, links), cleaned and safe
  // to render. Null for texts, plain emails, and replies whose quoted
  // history was cut off: those show `body`.
  html: string | null;
  subject: string | null;
  dateAdded: string | null;
  // Underlying email id (meta.email.messageIds tail) for reply threading.
  emailMessageId: string | null;
};

export type GhlContactConversation = {
  id: string;
  lastMessageDate: string | null;
  messages: GhlConversationMessage[];
};

function conversationsHeaders(accessToken: string): HeadersInit {
  return {
    ...getGhlApiHeaders(accessToken),
    Version: CONVERSATIONS_API_VERSION,
  };
}

function toIsoDate(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  if (typeof value === "string" && value) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  return null;
}

// All of a contact's conversations with their displayable messages, oldest
// message first within each conversation. Degrades to an empty list when GHL
// is unconfigured; throws on API failures so callers can tell "no messages"
// from "couldn't load".
export async function listContactConversations(
  contactId: string,
): Promise<GhlContactConversation[]> {
  const { accessToken, apiBaseUrl, locationId } = appConfig.ghl;
  if (!accessToken || !locationId) return [];

  const searchResponse = await ghlFetch(
    `${apiBaseUrl}/conversations/search?locationId=${encodeURIComponent(locationId)}&contactId=${encodeURIComponent(contactId)}&limit=20`,
    { headers: conversationsHeaders(accessToken) },
  );

  if (!searchResponse.ok) {
    throw new Error(`GHL conversations search failed (${searchResponse.status})`);
  }

  const searchData = (await searchResponse.json()) as {
    conversations?: { id?: string; lastMessageDate?: number }[];
  };
  const conversationRows = (searchData.conversations ?? []).filter(
    (conversation) => conversation.id,
  );

  const conversations = await Promise.all(
    conversationRows.map(async (conversation) => ({
      id: conversation.id as string,
      lastMessageDate: toIsoDate(conversation.lastMessageDate),
      messages: await listConversationMessages(conversation.id as string),
    })),
  );

  // Most recently active conversation first.
  return conversations.sort((a, b) =>
    (b.lastMessageDate ?? "").localeCompare(a.lastMessageDate ?? ""),
  );
}

async function listConversationMessages(
  conversationId: string,
): Promise<GhlConversationMessage[]> {
  const { accessToken, apiBaseUrl } = appConfig.ghl;
  if (!accessToken) return [];

  const response = await ghlFetch(
    `${apiBaseUrl}/conversations/${encodeURIComponent(conversationId)}/messages?limit=100`,
    { headers: conversationsHeaders(accessToken) },
  );

  if (!response.ok) {
    throw new Error(`GHL conversation messages fetch failed (${response.status})`);
  }

  const data = (await response.json()) as {
    messages?: { messages?: unknown[] } | unknown[];
  };
  const rawMessages = Array.isArray(data.messages)
    ? data.messages
    : (data.messages?.messages ?? []);

  const messages: GhlConversationMessage[] = [];
  const threads: Promise<GhlConversationMessage[] | null>[] = [];
  const singles: { message: GhlConversationMessage; emailId: string }[] = [];

  for (const raw of rawMessages) {
    if (!raw || typeof raw !== "object") continue;
    const message = raw as Record<string, unknown>;
    const messageType = String(message.messageType ?? "");
    if (!message.id || !DISPLAYABLE_MESSAGE_TYPES.has(messageType)) continue;

    const meta =
      message.meta && typeof message.meta === "object"
        ? (message.meta as Record<string, unknown>)
        : {};
    const emailMeta =
      meta.email && typeof meta.email === "object"
        ? (meta.email as Record<string, unknown>)
        : {};
    const emailMessageIds = Array.isArray(emailMeta.messageIds)
      ? emailMeta.messageIds.filter((id): id is string => typeof id === "string")
      : [];

    const rawBody = typeof message.body === "string" ? message.body : "";
    const contentType = String(message.contentType ?? "");

    const collapsed: GhlConversationMessage = {
      id: String(message.id),
      direction: message.direction === "inbound" ? "inbound" : "outbound",
      messageType,
      // An email's body here is already plain text, with its line breaks,
      // though GHL labels it text/html; only real markup is flattened.
      body: (contentType.includes("html")
        ? textFromMaybeHtml(rawBody)
        : rawBody.trim()
      ).replace(/\n{3,}/g, "\n\n"),
      html: null,
      subject:
        typeof emailMeta.subject === "string" && emailMeta.subject
          ? emailMeta.subject
          : null,
      dateAdded: toIsoDate(message.dateAdded),
      emailMessageId: emailMessageIds.at(-1) ?? null,
    };

    // GHL folds a whole email thread into one message row whose body is the
    // first email's — so a client's reply to a portal email would never show.
    // Expand threads into one message per email; a single-email row only
    // needs its formatting. Falls back to the collapsed row if a fetch fails.
    if (emailMessageIds.length > 1) {
      threads.push(
        listThreadEmails(collapsed, emailMessageIds).then(
          (emails) => emails ?? [collapsed],
        ),
      );
    } else if (emailMessageIds.length === 1) {
      singles.push({ message: collapsed, emailId: emailMessageIds[0] });
    } else {
      messages.push(collapsed);
    }
  }

  // Newest first, as GHL lists them: the most recent emails get their
  // formatting, anything older keeps the plain text it came with.
  threads.push(
    ...singles.map(async ({ message, emailId }, index) => {
      if (index >= MAX_FORMATTED_EMAILS) return [message];
      try {
        const { text, html } = readEmailBody(await fetchEmail(emailId));
        return [{ ...message, body: text || message.body, html }];
      } catch (error) {
        console.error("GHL email formatting fetch failed", error);
        return [message];
      }
    }),
  );

  for (const emails of await Promise.all(threads)) {
    if (emails) messages.push(...emails);
  }

  // The endpoint returns newest first; the drawer reads top-to-bottom.
  return messages.sort((a, b) =>
    (a.dateAdded ?? "").localeCompare(b.dateAdded ?? ""),
  );
}

// Longest thread tail fetched per message row; older emails in a longer
// thread are left out rather than fanning out unbounded GHL calls.
const MAX_THREAD_EMAILS = 20;

// Single emails per conversation fetched for their formatting.
const MAX_FORMATTED_EMAILS = 40;

type GhlEmail = {
  body: string;
  direction: string | null;
  subject: string | null;
  dateAdded: string | null;
};

// A sent email never changes, so each is fetched once per server process:
// reopening a drawer, or refreshing it after a send, only fetches new ones.
// Oldest entries drop out past the limit.
const EMAIL_CACHE_LIMIT = 500;
const emailCache = new Map<string, GhlEmail>();

// GHL allows 100 requests per 10 seconds; a long history is fetched a few
// emails at a time.
const MAX_PARALLEL_EMAILS = 8;
let activeEmailFetches = 0;
const waitingEmailFetches: (() => void)[] = [];

// One email with its HTML, which the message list leaves out. Throws when
// GHL can't supply it.
async function fetchEmail(emailId: string): Promise<GhlEmail> {
  const cached = emailCache.get(emailId);
  if (cached) return cached;

  const { accessToken, apiBaseUrl } = appConfig.ghl;
  if (!accessToken) throw new Error("GHL_ACCESS_TOKEN is not configured");

  if (activeEmailFetches >= MAX_PARALLEL_EMAILS) {
    // The finishing fetch hands its slot over, so the count stays as is.
    await new Promise<void>((resolve) => waitingEmailFetches.push(resolve));
  } else {
    activeEmailFetches += 1;
  }
  try {
    const response = await ghlFetch(
      `${apiBaseUrl}/conversations/messages/email/${encodeURIComponent(emailId)}`,
      { headers: conversationsHeaders(accessToken) },
    );
    if (!response.ok) {
      throw new Error(`GHL email message fetch failed (${response.status})`);
    }
    const data = (await response.json()) as {
      emailMessage?: Record<string, unknown>;
    } & Record<string, unknown>;
    const raw = data.emailMessage ?? data;
    const email: GhlEmail = {
      body: typeof raw.body === "string" ? raw.body : "",
      direction: typeof raw.direction === "string" ? raw.direction : null,
      subject: typeof raw.subject === "string" && raw.subject ? raw.subject : null,
      dateAdded: toIsoDate(raw.dateAdded),
    };
    // An empty body may still be processing; don't remember it.
    if (email.body) {
      emailCache.set(emailId, email);
      if (emailCache.size > EMAIL_CACHE_LIMIT) {
        emailCache.delete(emailCache.keys().next().value as string);
      }
    }
    return email;
  } finally {
    const next = waitingEmailFetches.shift();
    if (next) next();
    else activeEmailFetches -= 1;
  }
}

function readEmailBody(email: GhlEmail): { text: string; html: string | null } {
  const isHtml = /<\/?[a-z][a-z0-9]*(?:\s[^>]*)?\/?>/i.test(email.body);
  return {
    text: isHtml ? htmlToText(email.body) : email.body.trim(),
    html: isHtml
      ? messageDisplayHtml(linkifyHtml(sanitizeEmailHtml(email.body))) || null
      : null,
  };
}

// The individual emails behind a threaded message row, each as its own
// message with its real direction and only the newly typed text. Null when
// any fetch fails, so the caller can keep the collapsed row instead.
async function listThreadEmails(
  collapsed: GhlConversationMessage,
  emailMessageIds: string[],
): Promise<GhlConversationMessage[] | null> {
  try {
    return await Promise.all(
      emailMessageIds.slice(-MAX_THREAD_EMAILS).map(async (emailId) => {
        const email = await fetchEmail(emailId);
        const { text, html } = readEmailBody(email);
        // The thread's first email has no quote to strip; replies do.
        const body =
          emailId === emailMessageIds[0] ? text : stripQuotedReply(text);

        return {
          id: `${collapsed.id}:${emailId}`,
          direction: email.direction === "inbound" ? "inbound" : "outbound",
          messageType: collapsed.messageType,
          body: body || "(No new text in this reply.)",
          // The quote is cut from the text only, so a reply that had one
          // shows its text.
          html: body === text ? html : null,
          subject: email.subject ?? collapsed.subject,
          dateAdded: email.dateAdded ?? collapsed.dateAdded,
          emailMessageId: emailId,
        } satisfies GhlConversationMessage;
      }),
    );
  } catch (error) {
    console.error("GHL email thread expansion failed", error);
    return null;
  }
}

export type SendConversationMessageInput = {
  contactId: string;
  channel: "Email" | "SMS";
  // Plain-text message: the whole of a text, and an email's fallback
  // when there's no `html`.
  body: string;
  // An email written in the drawer's formatting editor. Cleaned here
  // (sanitizeEmailHtml) whatever the caller did. Ignored for SMS.
  html?: string | null;
  subject?: string | null;
  // Email id of the message being replied to; keeps the client's inbox
  // thread intact. Dropped automatically if GHL rejects it.
  replyToEmailMessageId?: string | null;
  // Ends an email with GHL's signature tag, which GHL fills with the
  // signature of the contact's assigned user. Ignored for SMS.
  includeSignature?: boolean;
  // Who is sending, for the email's From line (formatEmailFrom). Null
  // leaves the sender to GHL. Ignored for SMS.
  sender?: EmailSender | null;
  ghlLocationId: string | null;
  portalEventId: string | null;
  // Names of the GHL snippets inserted into this message, so a sent EC
  // Welcome snippet can start the coordinator chase in GHL.
  snippetNames?: string[];
  // GHL opportunity the drawer was opened from (an opportunity card), so a
  // sent proposal snippet can move it to Proposal Sent. Falls back to the
  // portal event's opportunity.
  opportunityId?: string | null;
};

export type SendConversationMessageOutcome =
  | { ok: true }
  | { ok: false; error: string };

// Sends a reply through GHL (as the location), so it lands in the same GHL
// conversation staff see in Conversations. An email names the sender as its
// From; if GHL refuses that From, it is sent again with GHL's default
// sender so the message still goes out. Requires the Private
// Integration's "write conversation messages" scope — a 401 here means that
// checkbox isn't ticked in GHL yet.
export async function sendConversationMessage(
  input: SendConversationMessageInput,
): Promise<SendConversationMessageOutcome> {
  const { accessToken, apiBaseUrl } = appConfig.ghl;

  if (!accessToken) {
    return { ok: false, error: "GHL_ACCESS_TOKEN is not configured" };
  }

  const signed = input.channel === "Email" && Boolean(input.includeSignature);
  // The signature tag stays outside the wrapper: GHL's signature brings its
  // own formatting.
  const formatted = input.html ? sanitizeEmailHtml(input.html) : "";
  const html = wrapEmailBody(
    formatted ? linkifyHtml(formatted) : textToEmailHtml(input.body),
  );

  const emailFrom =
    input.channel === "Email" ? formatEmailFrom(input.sender ?? null) : null;

  const send = async (withThreading: boolean, withFrom = true) =>
    ghlFetch(`${apiBaseUrl}/conversations/messages`, {
      method: "POST",
      headers: conversationsHeaders(accessToken),
      body: JSON.stringify({
        type: input.channel,
        contactId: input.contactId,
        ...(input.channel === "Email"
          ? {
              html: signed ? appendEmailSignature(html) : html,
              ...(input.subject ? { subject: input.subject } : {}),
              ...(withFrom && emailFrom ? { emailFrom } : {}),
              ...(withThreading && input.replyToEmailMessageId
                ? {
                    replyMessageId: input.replyToEmailMessageId,
                    emailReplyMode: "reply",
                  }
                : {}),
            }
          : { message: input.body }),
      }),
    });

  let response = await send(true);

  // A stale or unexpected reply id shouldn't block the message — retry once
  // as a fresh send.
  if (!response.ok && input.replyToEmailMessageId) {
    response = await send(false);
  }

  // GHL only sends from addresses its email service allows. A refused From
  // shouldn't block the message either: send it with GHL's default sender
  // and record that in the log.
  let fromRefused = false;
  if (
    !response.ok &&
    emailFrom &&
    response.status >= 400 &&
    response.status < 500 &&
    response.status !== 401
  ) {
    const retry = await send(false, false);
    if (retry.ok) {
      fromRefused = true;
      response = retry;
    }
  }

  const ok = response.ok;
  let error: string | null = null;

  if (!ok) {
    const responseText = await response.text().catch(() => "");
    error =
      response.status === 401
        ? "GHL rejected the send: the integration token is missing the write-conversations scope (enable it under Settings → Private Integrations in GHL)."
        : `GHL responded ${response.status}: ${responseText.slice(0, 300)}`;
  }

  await logIntegrationEvent({
    direction: "PORTAL_TO_GHL",
    eventType: "conversation_message_send",
    ghlLocationId: input.ghlLocationId,
    portalEventId: input.portalEventId,
    status: ok ? "success" : "error",
    message: ok
      ? `Sent a ${input.channel} reply to the contact's GHL conversation.`
      : "Failed sending a conversation reply through GHL.",
    details: {
      ghl_contact_id: input.contactId,
      channel: input.channel,
      // Read by the Coordinator Steps tab to tick the message steps.
      snippets: input.snippetNames ?? [],
      ...(input.opportunityId
        ? { ghl_opportunity_id: input.opportunityId }
        : {}),
      ...(input.channel === "Email"
        ? {
            signature: signed,
            email_from: fromRefused ? null : emailFrom,
            ...(fromRefused ? { email_from_refused: emailFrom } : {}),
          }
        : {}),
      ...(error ? { error } : {}),
    },
  });

  if (ok && hasCoordinatorIntroSnippet(input.snippetNames ?? [])) {
    await tagCoordinatorIntroSent(input);
  }

  if (ok && hasProposalSnippet(input.snippetNames ?? [])) {
    await moveOpportunityToProposalSent({
      contactId: input.contactId,
      opportunityId: input.opportunityId ?? null,
      portalEventId: input.portalEventId,
      ghlLocationId: input.ghlLocationId,
      snippetNames: input.snippetNames ?? [],
    });
  }

  return ok ? { ok: true } : { ok: false, error: error ?? "Unknown GHL error" };
}

// Adds the chase tag after an intro email. Never reports failure to the
// caller: the coordinator's message has already gone out by this point,
// and a failed tag must not make a successful send look broken. The
// integration log is where a missed chase gets diagnosed.
async function tagCoordinatorIntroSent(
  input: SendConversationMessageInput,
): Promise<void> {
  const result = await setContactTag(input.contactId, COORDINATOR_INTRO_TAG, true);
  await logIntegrationEvent({
    direction: "PORTAL_TO_GHL",
    eventType: "coordinator_intro_tag",
    ghlLocationId: input.ghlLocationId,
    portalEventId: input.portalEventId,
    status: result.ok ? "success" : "error",
    message: result.ok
      ? "Tagged the contact to start the Step 3 coordinator chase."
      : "Failed tagging the contact to start the Step 3 coordinator chase.",
    details: {
      ghl_contact_id: input.contactId,
      tag: COORDINATOR_INTRO_TAG,
      snippets: input.snippetNames ?? [],
      ...(result.ok ? {} : { error: result.error }),
    },
  }).catch(() => undefined);
}
