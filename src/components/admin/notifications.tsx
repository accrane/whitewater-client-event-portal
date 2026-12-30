"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ConversationView } from "@/components/admin/contact-conversations";
import { SlideOver } from "@/components/admin/slide-over";
import { Icon } from "@/components/ui/icon";
import type {
  AdminNotification,
  NotificationKind,
} from "@/lib/admin/notification-rules";
import { onNotificationsChanged } from "@/lib/admin/notification-events";
import { useDismiss } from "@/lib/use-dismiss";
import { useLocalStorageValue } from "@/lib/use-local-storage";

// The bell in the top bar. The provider sits in the shell and keeps the list
// fresh (on load, every minute while the tab is in view, on coming back to
// it, and just after a conversation is read); the bell only draws it. A
// client reply opens its conversation over whatever page you are on, so a
// half-filled form stays put.

const POLL_MS = 60_000;
// Items that clear by being opened, remembered per browser.
const OPENED_STORAGE_KEY = "admin-notifications-opened";
const OPENED_KEPT = 200;

type Feed = { items: AdminNotification[]; name: string | null };

// Every page has its own shell, so the last list is kept here to show at
// once on the next page. Keyed by whose bell it is.
let lastFeed: { scope: string; feed: Feed } | null = null;

type NotificationsValue = {
  // Null until the first load.
  items: AdminNotification[] | null;
  failed: boolean;
  name: string | null;
  openItem: (item: AdminNotification) => void;
  refresh: () => void;
};

const NotificationsContext = createContext<NotificationsValue>({
  items: null,
  failed: false,
  name: null,
  openItem: () => {},
  refresh: () => {},
});

export function useNotifications() {
  return useContext(NotificationsContext);
}

function parseOpened(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

export function NotificationsProvider({
  scope,
  children,
}: {
  // Whose bell this is (login, and the coordinator being viewed as).
  scope: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [feed, setFeed] = useState<Feed | null>(() =>
    lastFeed?.scope === scope ? lastFeed.feed : null,
  );
  const [failed, setFailed] = useState(false);
  const [openedRaw, setOpenedRaw] = useLocalStorageValue(OPENED_STORAGE_KEY, "[]");
  const [conversation, setConversation] =
    useState<AdminNotification["conversation"]>(null);
  // Only the newest request may set the list.
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const response = await fetch("/api/admin/notifications");
      if (!response.ok) throw new Error(String(response.status));
      const next = (await response.json()) as Feed;
      if (request !== requestRef.current) return;
      lastFeed = { scope, feed: next };
      setFeed(next);
      setFailed(false);
    } catch {
      // The list on screen stays; the bell says it may be out of date.
      if (request === requestRef.current) setFailed(true);
    }
  }, [scope]);

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const first = setTimeout(refreshIfVisible, 0);
    const timer = setInterval(refreshIfVisible, POLL_MS);
    document.addEventListener("visibilitychange", refreshIfVisible);
    // The server clears the reply just after it answers, so wait a moment.
    let soon: ReturnType<typeof setTimeout> | undefined;
    const stopListening = onNotificationsChanged(() => {
      clearTimeout(soon);
      soon = setTimeout(() => void refresh(), 1500);
    });
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      clearTimeout(soon);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      stopListening();
    };
  }, [refresh]);

  const openItem = useCallback(
    (item: AdminNotification) => {
      if (item.clearsOnOpen) {
        const opened = parseOpened(openedRaw).filter((id) => id !== item.id);
        setOpenedRaw(JSON.stringify([...opened, item.id].slice(-OPENED_KEPT)));
      }
      if (item.conversation) setConversation(item.conversation);
    },
    [openedRaw, setOpenedRaw],
  );

  const value = useMemo<NotificationsValue>(() => {
    const opened = new Set(parseOpened(openedRaw));
    return {
      items:
        feed?.items.filter((item) => !item.clearsOnOpen || !opened.has(item.id)) ??
        null,
      failed,
      name: feed?.name ?? null,
      openItem,
      refresh: () => void refresh(),
    };
  }, [feed, failed, openedRaw, openItem, refresh]);

  return (
    <NotificationsContext.Provider value={value}>
      {children}
      {conversation ? (
        <SlideOver
          onClose={() => {
            setConversation(null);
            // The board's own new-reply dots come with the page.
            if (pathname.startsWith("/admin/opportunities")) router.refresh();
          }}
          size="full"
        >
          {(requestClose) => (
            <ConversationView
              contactId={conversation.contactId}
              contactName={conversation.contactName}
              eventId={conversation.eventId ?? undefined}
              key={conversation.contactId}
              onClose={requestClose}
              opportunityId={conversation.opportunityId ?? undefined}
            />
          )}
        </SlideOver>
      ) : null}
    </NotificationsContext.Provider>
  );
}

export function NotificationBell() {
  const { items, failed, openItem, refresh } = useNotifications();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(rootRef, open, close);

  const count = items?.length ?? 0;
  const choose = (item: AdminNotification) => {
    setOpen(false);
    openItem(item);
  };

  return (
    <div className="relative" ref={rootRef}>
      <button
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={
          count === 0
            ? "Notifications"
            : `Notifications: ${count} need${count === 1 ? "s" : ""} attention`
        }
        className="relative flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-950"
        onClick={() => {
          if (!open) refresh();
          setOpen(!open);
        }}
        title="Notifications"
        type="button"
      >
        <Icon className="h-[18px] w-[18px]">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </Icon>
        {count > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#c81e1e] px-1 text-[10px] font-semibold leading-none text-[#ffffff] tabular-nums">
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          aria-label="Notifications"
          className="fixed inset-x-2 top-13 z-40 rounded-lg border border-slate-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-1.5 sm:w-96"
          role="region"
        >
          <p className="border-b border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-950">
            Notifications
          </p>
          {failed ? (
            <p className="border-b border-slate-100 px-4 py-2 text-xs text-red-700">
              Couldn&apos;t check for new notifications. Trying again shortly.
            </p>
          ) : null}
          {items === null ? (
            failed ? null : (
              <p className="px-4 py-6 text-center text-sm text-slate-500">Loading…</p>
            )
          ) : items.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">
              Nothing needs your attention.
            </p>
          ) : (
            <ul className="max-h-[min(28rem,70vh)] divide-y divide-slate-100 overflow-y-auto">
              {items.map((item) => (
                <li key={item.id}>
                  {item.href ? (
                    <Link
                      className={ROW_CLASSES}
                      href={item.href}
                      onClick={() => choose(item)}
                    >
                      <NotificationRow item={item} />
                    </Link>
                  ) : (
                    <button
                      className={ROW_CLASSES}
                      onClick={() => choose(item)}
                      type="button"
                    >
                      <NotificationRow item={item} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}

const ROW_CLASSES =
  "flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-slate-50 focus-visible:bg-slate-50";

const KIND_ICONS: Record<NotificationKind, ReactNode> = {
  reply: (
    <path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.7A8.4 8.4 0 0 1 4 11.5 8.5 8.5 0 0 1 12.5 3 8.5 8.5 0 0 1 21 11.5Z" />
  ),
  approval: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
      <path d="M14 2v6h6" />
      <path d="M12 12v3" />
      <path d="M12 18h.01" />
    </>
  ),
  approved: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12 2.5 2.5 4.5-5" />
    </>
  ),
  rejected: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m9 9 6 6" />
      <path d="m15 9-6 6" />
    </>
  ),
  review: (
    <>
      <path d="M9 4h6v3H9z" />
      <path d="M9 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3" />
      <path d="M9 13h6" />
      <path d="M9 17h4" />
    </>
  ),
};

const KIND_COLORS: Record<NotificationKind, string> = {
  reply: "text-blue-700",
  approval: "text-amber-700",
  approved: "text-emerald-700",
  rejected: "text-red-700",
  review: "text-slate-500",
};

function NotificationRow({ item }: { item: AdminNotification }) {
  return (
    <>
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${KIND_COLORS[item.kind]}`}>
        {KIND_ICONS[item.kind]}
      </Icon>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-slate-950">{item.title}</span>
        {item.detail ? (
          <span className="block truncate text-xs text-slate-500">{item.detail}</span>
        ) : null}
      </span>
      <time
        className="mt-0.5 shrink-0 text-xs text-slate-500 tabular-nums"
        dateTime={item.at}
        title={new Date(item.at).toLocaleString()}
      >
        {timeAgo(item.at)}
      </time>
    </>
  );
}

function timeAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))}d`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
