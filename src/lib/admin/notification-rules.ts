// What the top bar's bell lists, worked out from the current state of
// replies, contracts and client submissions rather than from stored
// notifications: an item is there while the thing needs doing and gone once
// it's done. Import-free so the tests can use it; the reads are in
// notifications.ts.

export type NotificationKind =
  | "reply"
  | "approval"
  | "approved"
  | "rejected"
  | "review";

export type AdminNotification = {
  // Stable while the item stands; a new reply or approval gets a new id.
  id: string;
  kind: NotificationKind;
  title: string;
  detail: string | null;
  // When it happened (ISO).
  at: string;
  // Page to open, or null when the item opens a conversation.
  href: string | null;
  conversation: {
    contactId: string;
    contactName: string | null;
    eventId: string | null;
    opportunityId: string | null;
  } | null;
  // News rather than work: nothing clears it, so opening it does (kept in
  // the browser).
  clearsOnOpen: boolean;
};

export type Owner = {
  coordinatorName: string | null;
  coordinatorEmail: string | null;
  coordinatorGhlUserId: string | null;
};

export type NotificationEvent = Owner & {
  id: string;
  name: string | null;
  contactName: string | null;
  opportunityId: string | null;
  // Still being worked: not archived, expired or already over.
  active: boolean;
  createdAt: string;
};

export type ReplyInput = {
  contactId: string;
  at: string;
  events: NotificationEvent[];
  // The open GHL opportunity, for contacts with no portal event yet.
  opportunity: (Owner & { id: string; contactName: string | null }) | null;
};

export type ContractInput = {
  id: string;
  name: string;
  status: string;
  createdBy: string | null;
  sentAt: string | null;
  updatedAt: string;
  rejectedAt: string | null;
  rejectedBy: string | null;
  // Set when a manager approved it recently.
  approvedAt: string | null;
  event: NotificationEvent;
};

export type ReviewType = "vendor" | "upload" | "checklist" | "facilitator";
export type ReviewInput = {
  type: ReviewType;
  at: string;
  event: NotificationEvent;
};

export type NotificationViewer = {
  email: string | null;
  // Managers approve contracts, and look after work nobody is assigned to.
  manager: boolean;
  owns: (owner: Owner) => boolean;
};

export function isUnassigned(owner: Owner): boolean {
  return (
    !owner.coordinatorName?.trim() &&
    !owner.coordinatorEmail?.trim() &&
    !owner.coordinatorGhlUserId?.trim()
  );
}

function sameEmail(a: string | null, b: string | null): boolean {
  return Boolean(a && b) && a!.trim().toLowerCase() === b!.trim().toLowerCase();
}

const REVIEWS: Record<
  ReviewType,
  { path: string; label: (count: number) => string }
> = {
  vendor: {
    path: "#vendors",
    label: (n) => (n === 1 ? "Vendor to review" : `${n} vendors to review`),
  },
  upload: {
    path: "#uploads",
    label: (n) => (n === 1 ? "Upload to review" : `${n} uploads to review`),
  },
  checklist: {
    path: "/checklist",
    label: (n) =>
      n === 1 ? "Checklist section to review" : `${n} checklist sections to review`,
  },
  facilitator: { path: "#facilitator", label: () => "Facilitator to review" },
};

export function buildNotifications(
  input: {
    replies: ReplyInput[];
    contracts: ContractInput[];
    reviews: ReviewInput[];
  },
  viewer: NotificationViewer,
): AdminNotification[] {
  const mine = (owner: Owner) =>
    viewer.owns(owner) || (viewer.manager && isUnassigned(owner));
  const items: AdminNotification[] = [];

  for (const reply of input.replies) {
    // A contact can have several events; one of the viewer's own wins, then
    // the newest.
    const events = [...reply.events].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    const event = events.find((e) => viewer.owns(e)) ?? events.find(mine) ?? null;
    const opportunity =
      events.length === 0 && reply.opportunity && mine(reply.opportunity)
        ? reply.opportunity
        : null;
    // A contact GHL no longer has an open opportunity for belongs to nobody.
    const orphaned = events.length === 0 && !reply.opportunity && viewer.manager;
    if (!event && !opportunity && !orphaned) continue;
    const contactName = event?.contactName ?? opportunity?.contactName ?? null;
    items.push({
      id: `reply:${reply.contactId}:${reply.at}`,
      kind: "reply",
      title: `${contactName ?? "A client"} replied`,
      detail: event?.name && event.name !== contactName ? event.name : null,
      at: reply.at,
      href: null,
      conversation: {
        contactId: reply.contactId,
        contactName,
        eventId: event?.id ?? null,
        opportunityId: event?.opportunityId ?? opportunity?.id ?? null,
      },
      clearsOnOpen: false,
    });
  }

  for (const contract of input.contracts) {
    const base = {
      // Contract names usually carry the event's name already.
      detail:
        contract.event.name && !contract.name.includes(contract.event.name)
          ? `${contract.event.name} · ${contract.name}`
          : contract.name,
      href: `/admin/events/${contract.event.id}/contracts`,
      conversation: null,
    };
    if (contract.status === "approval") {
      if (!viewer.manager) continue;
      const at = contract.sentAt ?? contract.updatedAt;
      items.push({
        ...base,
        id: `approval:${contract.id}:${at}`,
        kind: "approval",
        title: "Contract needs approval",
        at,
        clearsOnOpen: false,
      });
      continue;
    }
    if (!sameEmail(contract.createdBy, viewer.email) && !viewer.owns(contract.event)) {
      continue;
    }
    if (contract.status === "rejected") {
      const at = contract.rejectedAt ?? contract.updatedAt;
      items.push({
        ...base,
        id: `rejected:${contract.id}:${at}`,
        kind: "rejected",
        title: contract.rejectedBy
          ? `Contract rejected by ${contract.rejectedBy}`
          : "Contract rejected",
        at,
        clearsOnOpen: false,
      });
    } else if (
      contract.approvedAt &&
      (contract.status === "sent" || contract.status === "viewed")
    ) {
      items.push({
        ...base,
        id: `approved:${contract.id}:${contract.approvedAt}`,
        kind: "approved",
        title: "Contract approved and sent",
        at: contract.approvedAt,
        clearsOnOpen: true,
      });
    }
  }

  // One line per event and kind of submission, dated by the latest.
  const reviews = new Map<string, { input: ReviewInput; count: number }>();
  for (const review of input.reviews) {
    if (!review.event.active || !mine(review.event)) continue;
    const key = `review:${review.type}:${review.event.id}`;
    const known = reviews.get(key);
    reviews.set(key, {
      input: known && known.input.at > review.at ? known.input : review,
      count: (known?.count ?? 0) + 1,
    });
  }
  for (const [id, { input: review, count }] of reviews) {
    items.push({
      id,
      kind: "review",
      title: REVIEWS[review.type].label(count),
      detail: review.event.name,
      at: review.at,
      href: `/admin/events/${review.event.id}${REVIEWS[review.type].path}`,
      conversation: null,
      clearsOnOpen: false,
    });
  }

  return items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

// The profile button's letters: first and last name, else the login email's.
export function profileInitials(
  name: string | null | undefined,
  email: string | null | undefined,
): string {
  const words = (name?.trim() || (email ?? "").split("@")[0])
    .split(/[\s._+-]+/)
    .filter((word) => /^[\p{L}\p{N}]/u.test(word));
  if (words.length === 0) return "?";
  const letters =
    words.length === 1 ? words[0][0] : words[0][0] + words[words.length - 1][0];
  return letters.toUpperCase();
}
