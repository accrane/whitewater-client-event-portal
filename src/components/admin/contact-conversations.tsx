"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  EmailEditor,
  type EmailEditorHandle,
} from "@/components/admin/email-editor";
import { FollowUpPauseButton } from "@/components/admin/follow-up-pause-button";
import { SlideOver, SlideOverCloseButton } from "@/components/admin/slide-over";
import { announceNotificationsChanged } from "@/lib/admin/notification-events";
import { buttonClasses } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { htmlToText, textToEmailHtml } from "@/lib/ghl/html-text";
import {
  findSnippetPlaceholders,
  findUnfilledMergeTags,
} from "@/lib/ghl/snippet-merge-tags";
import {
  findWordRanges,
  messageMatches,
  searchWords,
} from "@/lib/ghl/message-search";
import { splitMessageLinks } from "@/lib/ghl/message-links";
import { VENUE_TIME_ZONE } from "@/lib/dates/event-dates";

// Speech-bubble button + slide-in drawer showing the primary contact's GHL
// conversation history for this event, with a reply box that sends through
// GHL (so replies land in the same Conversations thread staff see there).
// The reply box can pull in GHL snippets (inserted as editable text), and
// emails end with a GHL email signature unless the coordinator unticks it.
// The drawer covers the screen. On wide screens it is two columns, thread left
// (the larger) and reply box right; narrower, the reply box sits under the
// thread. The same view also sits docked beside the contract form
// (conversation-panel.tsx), where the reply box stays folded until asked for.

type DrawerMessage = {
  id: string;
  direction: "inbound" | "outbound";
  messageType: string;
  body: string;
  // An email's formatting, already sanitized by the server; null shows body.
  html: string | null;
  subject: string | null;
  dateAdded: string | null;
  emailMessageId: string | null;
};

type DrawerConversation = {
  id: string;
  lastMessageDate: string | null;
  messages: DrawerMessage[];
};

type ContactDnd = { all: boolean; sms: boolean; email: boolean };

type Snippet = {
  id: string;
  name: string;
  channel: "Email" | "SMS";
  subject: string | null;
  body: string;
  // Email snippets: the snippet's formatting (null for texts).
  html: string | null;
};

type TemplateList<T> =
  | { ok: true; items: T[] }
  | { ok: false; error: string };

// Whose signature GHL adds to an email sent from here: the contact's
// assigned user. Null when the contact has nobody assigned.
type Signer = { name: string | null; isSender: boolean } | null;

type MessageTemplates = {
  snippets: TemplateList<Snippet>;
  signer: Signer;
};

type ContactConversationsButtonProps = {
  // GHL contact id; null renders the button disabled.
  contactId: string | null;
  contactName: string | null;
  // Portal event id, when opened from an event page — links integration log
  // rows for sends back to the event.
  eventId?: string;
  // GHL opportunity id, when opened from an opportunity card — a sent
  // proposal snippet moves this opportunity to Proposal Sent.
  opportunityId?: string;
  // Smaller trigger for tight spots like opportunity cards.
  compact?: boolean;
  // Show the word "Conversations" beside the icon (pipeline cards), keeping
  // the icon trigger's new-reply dot and no page refresh on close.
  withText?: boolean;
  // Text for the trigger, which then renders as a labelled button instead
  // of the speech-bubble icon (Coordinator Steps).
  label?: string;
  // Look of the labelled button.
  labelVariant?: "primary" | "secondary";
  // The client has written in since anyone last opened this (pipeline cards).
  newReply?: boolean;
  // Called once the conversation has loaded (and the server has marked the
  // reply seen), so a failed load leaves the flag showing.
  onConversationLoaded?: () => void;
};

const channelLabels: Record<string, string> = {
  TYPE_EMAIL: "Email",
  TYPE_CUSTOM_EMAIL: "Email",
  TYPE_SMS: "SMS",
  TYPE_CUSTOM_SMS: "SMS",
  TYPE_LIVE_CHAT: "Chat",
  TYPE_WHATSAPP: "WhatsApp",
  TYPE_FACEBOOK: "Facebook",
  TYPE_INSTAGRAM: "Instagram",
  TYPE_GMB: "Google",
};

// Which compose channel answers a message of this GHL type; null for
// channels the drawer can't send on (chat, WhatsApp, social).
function channelOfMessageType(messageType: string): "Email" | "SMS" | null {
  if (messageType === "TYPE_SMS" || messageType === "TYPE_CUSTOM_SMS") return "SMS";
  if (messageType === "TYPE_EMAIL" || messageType === "TYPE_CUSTOM_EMAIL") {
    return "Email";
  }
  return null;
}

function formatMessageDate(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: VENUE_TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function ContactConversationsButton({
  contactId,
  contactName,
  eventId,
  opportunityId,
  compact = false,
  withText = false,
  label,
  labelVariant = "secondary",
  newReply = false,
  onConversationLoaded,
}: ContactConversationsButtonProps) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  // A labelled trigger sits on a step that a sent message can finish, so
  // the page is re-read when the drawer closes.
  const close = () => {
    setOpen(false);
    if (label) router.refresh();
  };

  return (
    <>
      {label ? (
        <button
          className={buttonClasses(labelVariant)}
          disabled={!contactId}
          onClick={() => setOpen(true)}
          title={contactId ? undefined : "No GHL contact linked"}
          type="button"
        >
          {label}
        </button>
      ) : (
      <Tooltip
        label={
          contactId
            ? newReply
              ? "Conversations: new reply"
              : "Conversations"
            : "No GHL contact linked"
        }
      >
        <button
          aria-label={
            newReply
              ? "Open conversations with this contact (new reply)"
              : "Open conversations with this contact"
          }
          className={`relative inline-flex items-center gap-1.5 rounded-full border border-slate-300 text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 ${
            withText ? "py-1 pl-2 pr-2.5 text-xs font-medium" : compact ? "p-1.5" : "p-2"
          }`}
          disabled={!contactId}
          onClick={() => setOpen(true)}
          type="button"
        >
          <SpeechBubbleIcon size={compact || withText ? 15 : 20} />
          {withText ? "Conversations" : null}
          {newReply ? (
            <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-white" />
          ) : null}
        </button>
      </Tooltip>
      )}
      {open && contactId ? (
        <SlideOver onClose={close} size="full">
          {(requestClose) => (
            <ConversationView
              contactId={contactId}
              contactName={contactName}
              eventId={eventId}
              onClose={requestClose}
              onLoaded={onConversationLoaded}
              opportunityId={opportunityId}
            />
          )}
        </SlideOver>
      ) : null}
    </>
  );
}

// Header, thread and reply box, filling a flex column its parent provides.
export function ConversationView({
  contactId,
  contactName,
  eventId,
  onClose,
  onLoaded,
  opportunityId,
  docked = false,
  active = true,
  seen = true,
  onToggleSize,
}: {
  contactId: string;
  contactName: string | null;
  eventId?: string;
  onClose: () => void;
  onLoaded?: () => void;
  opportunityId?: string;
  // In a side panel: one column at any screen width, reply box folded.
  docked?: boolean;
  // False while the parent keeps the view mounted but hidden.
  active?: boolean;
  // False while a panel that opened by itself hasn't been used: the client's
  // reply then stays flagged as new.
  seen?: boolean;
  // Switches between docked and full screen, where both exist.
  onToggleSize?: () => void;
}) {
  // Latest callback without making loadConversations (and its effect) re-run
  // whenever the parent re-renders.
  const onLoadedRef = useRef(onLoaded);
  useEffect(() => {
    onLoadedRef.current = onLoaded;
  });
  const [conversations, setConversations] = useState<DrawerConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // GHL Do Not Disturb for this contact; a channel with DND on is removed
  // from the reply box rather than left to fail at send time.
  const [dnd, setDnd] = useState<ContactDnd>({
    all: false,
    sms: false,
    email: false,
  });

  const [channel, setChannel] = useState<"Email" | "SMS">("Email");
  const [subject, setSubject] = useState("");
  // A text is plain; an email is written in the formatting editor, and the
  // two drafts are kept apart so switching channel loses neither.
  const [body, setBody] = useState("");
  const [emailHtml, setEmailHtml] = useState("");
  const [includeSignature, setIncludeSignature] = useState(true);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentNotice, setSentNotice] = useState<string | null>(null);
  // Snippets inserted into the current message, by name, sent along with it
  // so the server can tag the contact for an EC Welcome (see
  // coordinator-intro.ts). Cleared when the box is emptied or sent.
  const [insertedSnippets, setInsertedSnippets] = useState<string[]>([]);
  // The "[fill this in]" notes those snippets carried. Only these hold up
  // Send; brackets the coordinator types are left alone.
  const [snippetPlaceholders, setSnippetPlaceholders] = useState<string[]>([]);
  const forgetSnippets = () => {
    setInsertedSnippets([]);
    setSnippetPlaceholders([]);
  };
  const changeBody = (next: string) => {
    setBody(next);
    if (next.trim() === "") forgetSnippets();
  };
  const changeEmailHtml = (next: string) => {
    setEmailHtml(next);
    if (next === "") forgetSnippets();
  };

  // Snippets load once per drawer open (cached server-side); null until
  // they arrive so the menu can say "Loading…".
  const [templates, setTemplates] = useState<MessageTemplates | null>(null);
  const [templatesError, setTemplatesError] = useState<string | null>(null);

  const [replyOpen, setReplyOpen] = useState(false);
  const composing = !docked || replyOpen;

  const [search, setSearch] = useState("");
  const words = useMemo(() => searchWords(search), [search]);

  // When the loaded history was read; clearing the "New reply" flag up to
  // that moment waits until the panel is used.
  const [unseenReadAt, setUnseenReadAt] = useState<string | null>(null);
  const seenRef = useRef(seen);
  useEffect(() => {
    seenRef.current = seen;
  });
  useEffect(() => {
    if (!seen || !unseenReadAt) return;
    // Missing this only leaves the flag up a little longer.
    void fetch(`/api/ghl/contacts/${contactId}/conversations/seen`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ readAt: unseenReadAt }),
    })
      .then(announceNotificationsChanged)
      .catch(() => undefined);
  }, [seen, unseenReadAt, contactId]);

  const threadRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const emailEditorRef = useRef<EmailEditorHandle>(null);
  // The picker follows the contact's last inbound message once, on the
  // first load; later refreshes (after a send) leave the coordinator's choice.
  const channelDefaulted = useRef(false);

  // State updates only happen after the fetch resolves (loading starts true),
  // so the initial effect never sets state synchronously.
  const loadConversations = useCallback(async () => {
    try {
      const peek = !seenRef.current;
      const res = await fetch(
        `/api/ghl/contacts/${contactId}/conversations${peek ? "?peek=1" : ""}`,
      );
      const data = (await res.json()) as {
        conversations?: DrawerConversation[];
        dnd?: ContactDnd;
        readAt?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || "Unable to load conversations");
      }
      const list = data.conversations ?? [];
      setConversations(list);
      setUnseenReadAt(peek ? (data.readAt ?? null) : null);
      const nextDnd = data.dnd ?? { all: false, sms: false, email: false };
      setDnd(nextDnd);
      setChannel((current) => {
        let preferred: "Email" | "SMS" = current;
        if (!channelDefaulted.current) {
          channelDefaulted.current = true;
          // Answer on the channel the contact last used to reach us.
          const lastInbound = list
            .flatMap((conversation) => conversation.messages)
            .filter((message) => message.direction === "inbound")
            .sort((a, b) => (b.dateAdded ?? "").localeCompare(a.dateAdded ?? ""))[0];
          const inferred = lastInbound
            ? channelOfMessageType(lastInbound.messageType)
            : null;
          if (inferred) preferred = inferred;
        }
        // Never leave the compose box on a channel DND has taken away.
        if (preferred === "SMS" && nextDnd.sms && !nextDnd.email) return "Email";
        if (preferred === "Email" && nextDnd.email && !nextDnd.sms) return "SMS";
        return preferred;
      });
      setLoadError(null);
      onLoadedRef.current?.();
      if (!peek) announceNotificationsChanged();
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "Unable to load conversations",
      );
    } finally {
      setLoading(false);
    }
  }, [contactId]);

  const loadTemplates = useCallback(
    async (refresh = false) => {
      try {
        // The event id lets the server fill the event's merge tags
        // (coordinator, event name/date, portal link) along with the contact's.
        const params = new URLSearchParams();
        if (refresh) params.set("refresh", "1");
        if (eventId) params.set("eventId", eventId);
        const query = params.toString();
        const res = await fetch(
          `/api/ghl/contacts/${contactId}/message-templates${query ? `?${query}` : ""}`,
        );
        const data = (await res.json()) as Partial<MessageTemplates> & {
          error?: string;
        };
        if (!res.ok || !data.snippets) {
          throw new Error(data.error || "Unable to load snippets");
        }
        setTemplates({ snippets: data.snippets, signer: data.signer ?? null });
        setTemplatesError(null);
      } catch (error) {
        setTemplatesError(
          error instanceof Error ? error.message : "Unable to load snippets",
        );
      }
    },
    [contactId, eventId],
  );

  useEffect(() => {
    (async () => {
      await Promise.all([loadConversations(), loadTemplates()]);
    })();
  }, [loadConversations, loadTemplates]);

  // Land at the latest message once the thread renders (or is first shown),
  // and go back to the same place after a search or after being hidden. Only the thread scrolls: scrollIntoView would move the page behind a
  // docked panel too.
  const searching = words.length > 0;
  const landedOn = useRef<DrawerConversation[] | null>(null);
  const readingAt = useRef(0);
  useEffect(() => {
    const thread = threadRef.current;
    if (loading || !active || !thread || searching) return;
    if (landedOn.current === conversations) {
      thread.scrollTop = readingAt.current;
      return;
    }
    landedOn.current = conversations;
    thread.scrollTop = thread.scrollHeight;
  }, [loading, active, searching, conversations]);

  const allMessages = conversations.flatMap((c) => c.messages);
  const shownMessages = words.length
    ? allMessages.filter((message) => messageMatches(message, words))
    : allMessages;

  // Marks the searched words. The browser paints them over the text as it
  // stands, so a formatted email's own markup is never touched; one without
  // support just shows the matching messages unmarked.
  useEffect(() => {
    const thread = threadRef.current;
    if (!thread || typeof Highlight === "undefined" || !CSS.highlights) return;
    if (!words.length) return;
    const ranges: Range[] = [];
    for (const element of thread.querySelectorAll("[data-message-text]")) {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const [start, end] of findWordRanges(node.textContent ?? "", words)) {
          const range = new Range();
          range.setStart(node, start);
          range.setEnd(node, end);
          ranges.push(range);
        }
      }
    }
    CSS.highlights.set("conversation-search", new Highlight(...ranges));
    return () => {
      CSS.highlights.delete("conversation-search");
    };
  }, [words, conversations]);

  // From a search result back to the whole thread, at that message.
  const showInThread = (messageId: string) => {
    setSearch("");
    requestAnimationFrame(() => {
      const thread = threadRef.current;
      const target = thread?.querySelector(
        `[data-message-id="${CSS.escape(messageId)}"]`,
      );
      if (!thread || !target) return;
      thread.scrollTop +=
        target.getBoundingClientRect().top - thread.getBoundingClientRect().top - 12;
    });
  };
  const lastEmail = [...allMessages]
    .reverse()
    .find((m) => m.messageType.includes("EMAIL"));
  const replySubject = lastEmail?.subject
    ? `Re: ${lastEmail.subject.replace(/^Re:\s*/i, "")}`
    : "";

  // Drops the snippet at the cursor (or appends), and fills an empty
  // subject line from an email snippet's own subject. An email snippet goes
  // into the editor with its formatting.
  const insertSnippet = (snippet: Snippet) => {
    setInsertedSnippets((current) =>
      current.includes(snippet.name) ? current : [...current, snippet.name],
    );
    setSnippetPlaceholders((current) => [
      ...new Set([
        ...current,
        ...findSnippetPlaceholders(`${snippet.subject ?? ""}\n${snippet.body}`),
      ]),
    ]);
    if (channel === "Email") {
      emailEditorRef.current?.insertHtml(
        snippet.html ?? textToEmailHtml(snippet.body),
      );
      if (snippet.subject && !subject.trim()) setSubject(snippet.subject);
      return;
    }
    const textarea = bodyRef.current;
    const start = textarea?.selectionStart ?? body.length;
    const end = textarea?.selectionEnd ?? body.length;
    const before = body.slice(0, start);
    const after = body.slice(end);
    const separator = before && !before.endsWith("\n") ? "\n" : "";
    const next = `${before}${separator}${snippet.body}${after}`;
    setBody(next);
    if (snippet.channel === "Email" && snippet.subject && !subject.trim()) {
      setSubject(snippet.subject);
    }
    // Put the caret after the inserted text once React has re-rendered.
    const caret = before.length + separator.length + snippet.body.length;
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(caret, caret);
    });
  };

  const messageText = channel === "Email" ? `${subject}\n${emailHtml}` : body;
  // Merge tags the server couldn't fill are still in the text; GHL sends
  // each one as a blank, so call them out before the coordinator hits Send.
  // (The email's HTML is checked as is, so a tag inside a link counts too.)
  const unfilledTags = findUnfilledMergeTags(messageText);
  // Notes from a snippet still waiting for the coordinator's own words. The
  // client would get them word for word, so they must go before Send.
  const remainingPlaceholders = findSnippetPlaceholders(messageText).filter(
    (placeholder) => snippetPlaceholders.includes(placeholder),
  );

  const emailText = emailHtml ? htmlToText(emailHtml) : "";
  const channelBlocked = channel === "SMS" ? dnd.sms : dnd.email;
  const canSend =
    Boolean((channel === "Email" ? emailText : body).trim()) &&
    !channelBlocked &&
    remainingPlaceholders.length === 0;

  const handleSend = async () => {
    if (!canSend || sending) return;
    setSending(true);
    setSendError(null);
    setSentNotice(null);
    try {
      const res = await fetch(`/api/ghl/contacts/${contactId}/conversations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel,
          body: channel === "Email" ? emailText : body,
          html: channel === "Email" ? emailHtml : undefined,
          eventId,
          subject: channel === "Email" ? subject.trim() || replySubject : undefined,
          replyToEmailMessageId:
            channel === "Email"
              ? (lastEmail?.emailMessageId ?? undefined)
              : undefined,
          includeSignature: channel === "Email" ? includeSignature : undefined,
          opportunityId,
          snippetNames: insertedSnippets,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Unable to send the message");
      }
      setSentNotice(
        "Sent through GHL. It may take a moment to appear in the thread.",
      );
      if (channel === "Email") {
        emailEditorRef.current?.clear();
        setEmailHtml("");
      } else {
        setBody("");
      }
      setSubject("");
      forgetSnippets();
      // GHL can take a moment to index the new message; a short delay makes
      // the refresh actually show it.
      setTimeout(() => void loadConversations(), 1500);
    } catch (error) {
      setSendError(
        error instanceof Error ? error.message : "Unable to send the message",
      );
    } finally {
      setSending(false);
    }
  };

  const snippetList: TemplateList<Snippet> | null = templates
    ? templates.snippets.ok
      ? {
          ok: true,
          items: templates.snippets.items.filter(
            (snippet) => snippet.channel === channel,
          ),
        }
      : templates.snippets
    : templatesError
      ? { ok: false, error: templatesError }
      : null;

  const hasDraft = Boolean((channel === "Email" ? emailText : body).trim());

  return (
        <>
        <header
          className={`flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 ${
            docked ? "px-4 py-3" : "p-5"
          }`}
        >
          <div className="min-w-0">
            <p className="type-label text-slate-500">
              Conversations
            </p>
            <h2
              className={`mt-0.5 truncate font-semibold text-slate-950 ${docked ? "text-base" : "text-lg"}`}
            >
              {contactName || "Event contact"}
            </h2>
            {docked ? null : (
              <>
                <p className="mt-0.5 text-xs text-slate-500">
                  Synced live from GoHighLevel. Replies send through GHL and stay
                  in the same thread.
                </p>
                <div className="mt-2">
                  <FollowUpPauseButton
                    contactId={contactId}
                    contactName={contactName}
                    eventId={eventId}
                  />
                </div>
              </>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onToggleSize ? (
              <button
                className={buttonClasses("ghost", "sm")}
                onClick={onToggleSize}
                type="button"
              >
                {docked ? "Full screen" : "Back to side by side"}
              </button>
            ) : null}
            <SlideOverCloseButton onClick={onClose} />
          </div>
        </header>

        <div className={`flex min-h-0 flex-1 flex-col ${docked ? "" : "lg:flex-row"}`}>
        <div className={`flex min-h-0 min-w-0 flex-1 flex-col ${docked ? "" : "lg:flex-[3]"}`}>
        <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-4 py-2">
          <input
            aria-label="Search this conversation"
            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-800"
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              // Escape clears the search first, before closing anything.
              if (event.key === "Escape" && search) {
                event.stopPropagation();
                setSearch("");
              }
            }}
            placeholder="Search messages (guests, parking, BBQ…)"
            type="search"
            value={search}
          />
          <span aria-live="polite" className="shrink-0 text-xs text-slate-500">
            {words.length && !loading
              ? `${shownMessages.length} of ${allMessages.length}`
              : ""}
          </span>
        </div>
        <div
          className={`min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-slate-50 [scrollbar-color:var(--color-slate-400)_transparent] ${docked ? "p-3" : "p-5"}`}
          onScroll={(event) => {
            if (active && !searching) readingAt.current = event.currentTarget.scrollTop;
          }}
          ref={threadRef}
          // Reachable by keyboard, so it can be scrolled without a mouse.
          tabIndex={0}
        >
          {loading ? (
            <p className="text-sm text-slate-500">Loading conversations…</p>
          ) : loadError ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
              {loadError}
            </div>
          ) : allMessages.length === 0 ? (
            <p className="text-sm text-slate-500">
              No email or SMS history with this contact yet.
            </p>
          ) : shownMessages.length === 0 ? (
            <p className="text-sm text-slate-500">
              No messages have {words.length === 1 ? "that word" : "all of those words"}.
            </p>
          ) : (
            shownMessages.map((message) => (
              <div
                data-message-id={message.id}
                className={`flex ${message.direction === "outbound" ? "justify-end" : "justify-start"}`}
                key={message.id}
              >
                <div
                  className={`${docked ? "max-w-[94%]" : "max-w-[min(85%,48rem)]"} min-w-[60%] overflow-hidden rounded-2xl text-sm ${
                    message.direction === "outbound"
                      ? "rounded-br-md bg-slate-900 text-slate-100"
                      : "rounded-bl-md border border-slate-200 bg-white text-slate-800"
                  }`}
                >
                  {/* Title bar: fixed dark gray + white regardless of theme,
                      so it reads as a header on both bubble colors. */}
                  <p className="flex items-center gap-1.5 border-t-2 border-[var(--brand)] bg-[#404040] px-4 py-2 type-label text-[#ffffff]">
                    <ChannelIcon messageType={message.messageType} />
                    <span className="truncate">
                      {message.direction === "outbound"
                        ? "Whitewater"
                        : contactName || "Contact"}
                      {" · "}
                      {channelLabels[message.messageType] ?? "Message"}
                    </span>
                    <span className="ml-auto shrink-0 pl-3 text-[#ffffff]/75">
                      {formatMessageDate(message.dateAdded)}
                    </span>
                  </p>
                  <div className="px-4 py-3" data-message-text>
                    {message.subject ? (
                      <p className="mb-1.5 text-xs font-semibold">
                        {message.subject}
                      </p>
                    ) : null}
                    {message.html ? (
                      <div
                        className="leading-6 [overflow-wrap:anywhere] [&>*+*]:mt-3 [&_a]:font-medium [&_a]:underline! [&_a]:underline-offset-2 [&_blockquote]:border-l-2 [&_blockquote]:border-current/30 [&_blockquote]:pl-3 [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-6 [&_p+p]:mt-3 [&_ul]:list-disc [&_ul]:pl-6"
                        // Sanitized on the server (messageDisplayHtml).
                        dangerouslySetInnerHTML={{ __html: message.html }}
                      />
                    ) : (
                      <p className="whitespace-pre-wrap break-words leading-6">
                        {message.body ? (
                          <MessageBody
                            body={message.body}
                            outbound={message.direction === "outbound"}
                          />
                        ) : (
                          "(no text content)"
                        )}
                      </p>
                    )}
                  </div>
                  {words.length ? (
                    <button
                      className="block px-4 pb-3 text-xs font-semibold underline underline-offset-2"
                      onClick={() => showInThread(message.id)}
                      type="button"
                    >
                      Show in conversation
                    </button>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>
        </div>

        {docked ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 px-4 py-2">
            <button
              aria-expanded={replyOpen}
              className={buttonClasses(replyOpen ? "ghost" : "secondary", "sm")}
              onClick={() => setReplyOpen((value) => !value)}
              type="button"
            >
              {replyOpen ? "Hide reply" : hasDraft ? "Continue reply" : "Reply"}
            </button>
            <button
              className={buttonClasses("ghost", "sm")}
              onClick={() => void loadConversations()}
              type="button"
            >
              Check for new messages
            </button>
          </div>
        ) : null}
        {/* Hidden rather than unmounted, so a draft survives folding. */}
        <footer
          className={
            !composing
              ? "hidden"
              : docked
                ? "flex min-w-0 shrink-0 flex-col gap-2 px-4 pb-4"
                : "flex min-w-0 flex-col gap-2 border-t border-slate-200 p-4 lg:min-h-0 lg:flex-[2] lg:overflow-y-auto lg:border-l lg:border-t-0 lg:p-5"
          }
        >
          {sendError ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
              {sendError}
            </p>
          ) : null}
          {sentNotice ? (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {sentNotice}
            </p>
          ) : null}
          {dnd.all || (dnd.sms && dnd.email) ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              This contact has Do Not Disturb turned on in GoHighLevel for
              every channel. Messages can&apos;t be sent from here until it is
              lifted on the GHL contact.
            </p>
          ) : dnd.sms ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Texting is off: this contact has Do Not Disturb for SMS in
              GoHighLevel. Email is still available.
            </p>
          ) : dnd.email ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Email is off: this contact has Do Not Disturb for email in
              GoHighLevel. SMS is still available.
            </p>
          ) : null}
          <div className="flex items-center gap-2">
            <select
              className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-800"
              onChange={(e) => setChannel(e.target.value === "SMS" ? "SMS" : "Email")}
              value={channel}
            >
              {!dnd.email ? <option value="Email">Email</option> : null}
              {!dnd.sms ? <option value="SMS">SMS</option> : null}
            </select>
            {channel === "Email" ? (
              <input
                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-800"
                onChange={(e) => setSubject(e.target.value)}
                placeholder={replySubject || "Subject"}
                type="text"
                value={subject}
              />
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <InsertMenu
              opensUp={docked}
              emptyLabel={`No ${channel === "SMS" ? "SMS" : "email"} snippets in GHL yet.`}
              label="Insert snippet"
              list={snippetList}
              onPick={insertSnippet}
              onRefresh={() => void loadTemplates(true)}
              renderItem={(snippet) => (
                <>
                  <span className="block truncate font-medium text-slate-800">
                    {snippet.name}
                  </span>
                  <span className="block truncate text-[11px] text-slate-500">
                    {snippet.subject ?? snippet.body}
                  </span>
                </>
              )}
              searchText={(snippet) =>
                `${snippet.name} ${snippet.subject ?? ""} ${snippet.body}`
              }
            />
          </div>

          {/* Hidden rather than unmounted, so an email draft survives a
              switch to SMS and back. */}
          <div className={
              channel !== "Email"
                ? "hidden"
                : docked
                  ? "flex h-60 min-h-0 flex-col"
                  : "flex min-h-0 flex-col lg:flex-1"
            }>
            <EmailEditor
              onChange={changeEmailHtml}
              placeholder={`Reply to ${contactName || "the contact"} by email…`}
              ref={emailEditorRef}
            />
          </div>
          {channel === "SMS" ? (
            <textarea
              className={`w-full rounded-lg border border-slate-300 px-3 py-2 text-sm leading-6 text-slate-800 ${
                docked ? "h-32 resize-none" : "min-h-20 lg:min-h-48 lg:flex-1 lg:resize-none"
              }`}
              onChange={(e) => changeBody(e.target.value)}
              placeholder={`Reply to ${contactName || "the contact"} by text…`}
              ref={bodyRef}
              value={body}
            />
          ) : null}
          {unfilledTags.length > 0 ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {unfilledTags.length === 1 ? "This tag" : "These tags"} couldn&apos;t
              be filled in and will send as a blank:{" "}
              <span className="font-mono">{unfilledTags.join(", ")}</span>.
              Replace {unfilledTags.length === 1 ? "it" : "them"} with the real
              text before sending.
            </p>
          ) : null}
          {remainingPlaceholders.length > 0 ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              This snippet has {remainingPlaceholders.length === 1 ? "a spot" : "spots"}{" "}
              for you to fill in:{" "}
              <span className="font-semibold">{remainingPlaceholders.join(", ")}</span>.
              Replace or delete {remainingPlaceholders.length === 1 ? "it" : "them"} to
              send.
              {remainingPlaceholders.some((placeholder) =>
                /final (balance|invoice) link/i.test(placeholder),
              ) ? (
                <>
                  {" "}
                  The link fills in by itself once the event has a sent Final
                  Payment contract. If the balance is already paid, delete that
                  line.
                </>
              ) : null}
            </p>
          ) : null}
          <div className="flex items-start gap-3">
            {channel === "Email" ? (
              <SignatureOption
                checked={includeSignature}
                onChange={setIncludeSignature}
                signer={templates ? templates.signer : undefined}
              />
            ) : null}
            <button
              className={`${buttonClasses("primary", "sm")} ml-auto shrink-0`}
              disabled={sending || !canSend}
              onClick={() => void handleSend()}
              type="button"
            >
              {sending ? "Sending…" : `Send ${channel}`}
            </button>
          </div>
        </footer>
        </div>
        </>
  );
}

// The signature checkbox beside Send. The signature itself can't be read from
// GHL, so the label names whose it will be instead of previewing it. An
// undefined signer means the compose info hasn't loaded (or failed to).
function SignatureOption({
  checked,
  onChange,
  signer,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  signer: Signer | undefined;
}) {
  if (signer === null) {
    return (
      <p className="text-xs text-slate-500">
        No email signature: this contact has no coordinator assigned in GHL.
      </p>
    );
  }

  const whose = !signer
    ? "the GHL email signature"
    : signer.isSender
      ? "my GHL email signature"
      : signer.name
        ? `${signer.name}'s GHL email signature`
        : "the assigned coordinator's GHL email signature";

  return (
    <label className="flex min-w-0 items-start gap-2 text-xs text-slate-600">
      <input
        checked={checked}
        className="mt-px h-4 w-4 shrink-0 rounded border-slate-300"
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <span>
        Add {whose}
        {signer && !signer.isSender ? (
          <span className="block text-slate-500">
            GHL signs with the contact&apos;s assigned coordinator.
          </span>
        ) : null}
      </span>
    </label>
  );
}

// Small picker for the snippet menu, opening upward when the reply box sits
// under the thread and downward when it has its own column:
// a filter box over a scrollable list, with the loading / scope-error /
// empty states rendered inside the panel so the trigger is always clickable
// and the coordinator sees exactly why a list is empty.
function InsertMenu<T extends { id: string }>({
  label,
  list,
  emptyLabel,
  onPick,
  onRefresh,
  opensUp = false,
  renderItem,
  searchText,
}: {
  label: string;
  list: TemplateList<T> | null;
  emptyLabel: string;
  onPick: (item: T) => void;
  onRefresh: () => void;
  // Always upward, for a reply box at the foot of a side panel.
  opensUp?: boolean;
  renderItem: (item: T) => ReactNode;
  searchText: (item: T) => string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      cancelAnimationFrame(frame);
    };
  }, [open]);

  const normalizedQuery = query.trim().toLowerCase();
  const items =
    list?.ok
      ? list.items.filter(
          (item) =>
            !normalizedQuery ||
            searchText(item).toLowerCase().includes(normalizedQuery),
        )
      : [];

  return (
    <div className="relative" ref={rootRef}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        className={`${buttonClasses("secondary", "sm")} gap-1`}
        onClick={() => setOpen((value) => !value)}
        type="button"
      >
        {label}
        <ChevronIcon />
      </button>
      {open ? (
        <div
          className={`absolute bottom-full left-0 z-10 mb-1 w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-slate-200 bg-white shadow-xl ${
            opensUp ? "" : "lg:bottom-auto lg:top-full lg:mb-0 lg:mt-1 lg:w-96"
          }`}
          // Escape closes just this menu, not the whole drawer.
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              setOpen(false);
            }
          }}
          role="menu"
        >
          <div className="border-b border-slate-100 p-2">
            <input
              className="w-full rounded-md border border-slate-200 px-2 py-1 text-sm text-slate-800"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search…"
              ref={searchRef}
              type="search"
              value={query}
            />
          </div>
          <div className={`overflow-y-auto py-1 ${opensUp ? "max-h-48" : "max-h-64 lg:max-h-96"}`}>
            {list === null ? (
              <p className="px-3 py-2 text-xs text-slate-500">Loading…</p>
            ) : !list.ok ? (
              <div className="space-y-2 px-3 py-2">
                <p className="text-xs text-red-800">{list.error}</p>
                <button
                  className="text-xs font-semibold text-slate-600 underline-offset-2 hover:underline"
                  onClick={onRefresh}
                  type="button"
                >
                  Try again
                </button>
              </div>
            ) : items.length === 0 ? (
              <p className="px-3 py-2 text-xs text-slate-500">
                {normalizedQuery ? "No matches." : emptyLabel}
              </p>
            ) : (
              items.map((item) => (
                <button
                  className="block w-full px-3 py-2 text-left text-sm transition hover:bg-slate-100"
                  key={item.id}
                  onClick={() => {
                    onPick(item);
                    setOpen(false);
                    setQuery("");
                  }}
                  role="menuitem"
                  type="button"
                >
                  {renderItem(item)}
                </button>
              ))
            )}
          </div>
          {list?.ok ? (
            <div className="border-t border-slate-100 px-3 py-1.5 text-right">
              <button
                className="text-[11px] font-medium text-slate-500 underline-offset-2 hover:underline"
                onClick={onRefresh}
                type="button"
              >
                Refresh from GHL
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ChevronIcon() {
  return (
    <svg fill="none" height="12" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" width="12">
      <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Envelope for email, phone for SMS, a bubble for anything else (chat,
// WhatsApp, social) so a glance down the thread shows how each message
// travelled.
function ChannelIcon({ messageType }: { messageType: string }) {
  const channel = channelOfMessageType(messageType);
  const common = {
    "aria-hidden": true,
    fill: "none",
    height: 13,
    stroke: "currentColor",
    strokeWidth: 1.8,
    viewBox: "0 0 24 24",
    width: 13,
  } as const;
  if (channel === "Email") {
    return (
      <svg {...common}>
        <rect height="14" rx="2" width="18" x="3" y="5" />
        <path d="M3 7l9 6 9-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (channel === "SMS") {
    return (
      <svg {...common}>
        <rect height="18" rx="2.5" width="11" x="6.5" y="3" />
        <path d="M10.5 17.5h3" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path
        d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5v-7Z"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SpeechBubbleIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      fill="none"
      height={size}
      stroke="currentColor"
      strokeWidth="1.8"
      viewBox="0 0 24 24"
      width={size}
    >
      <path
        d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// A message's text with every printed link shown as a short chip (the site
// it goes to) that opens the full address in a new tab; hovering shows the
// whole address. See splitMessageLinks.
function MessageBody({ body, outbound }: { body: string; outbound: boolean }) {
  return (
    <>
      {splitMessageLinks(body).map((piece, index) =>
        piece.kind === "text" ? (
          piece.text
        ) : (
          <a
            className={`mx-0.5 inline-flex max-w-full items-center gap-1 rounded-md px-1.5 align-baseline text-xs font-medium whitespace-nowrap underline-offset-2 hover:underline ${
              outbound
                ? "bg-white/15 text-white"
                : "bg-slate-100 text-slate-700"
            }`}
            href={piece.href}
            key={index}
            rel="noopener noreferrer"
            target="_blank"
            title={piece.href}
          >
            <svg
              aria-hidden
              className="h-3 w-3 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              viewBox="0 0 24 24"
            >
              <path d="M7 17 17 7" />
              <path d="M7 7h10v10" />
            </svg>
            <span className="truncate">{piece.label}</span>
          </a>
        ),
      )}
    </>
  );
}
