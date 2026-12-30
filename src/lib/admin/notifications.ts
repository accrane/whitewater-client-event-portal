import "server-only";

import {
  resolveCurrentCoordinator,
} from "@/lib/admin/current-coordinator";
import { isCurrentCoordinatorsEvent } from "@/lib/admin/event-filters";
import { parseGhlSnapshot } from "@/lib/admin/events";
import {
  buildNotifications,
  type AdminNotification,
  type ContractInput,
  type NotificationEvent,
  type ReplyInput,
  type ReviewInput,
  type ReviewType,
} from "@/lib/admin/notification-rules";
import type { StaffUser } from "@/lib/admin/session";
import { venueDay } from "@/lib/dates/event-dates";
import { appConfig } from "@/lib/env";
import { cachedGhlLookup, GhlLookupError } from "@/lib/ghl/lookup-cache";
import { searchPipelineOpportunityPages } from "@/lib/ghl/opportunities";
import { hasUnseenReply } from "@/lib/ghl/reply-flags";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

// The top bar's bell (GET /api/admin/notifications, polled by every open
// page): local tables only. GHL is asked for one thing, who an open
// opportunity belongs to, when a client who wrote in has no portal event yet,
// and that answer is cached for five minutes.

const ID_CHUNK = 100;
const APPROVED_FOR_MS = 7 * 24 * 60 * 60 * 1000;
const REPLY_ROWS = 1000;

type OpportunityOwner = {
  id: string;
  contactName: string | null;
  assignedTo: string | null;
};

const openOpportunityOwners = cachedGhlLookup<Record<string, OpportunityOwner>>({
  key: ["open-opportunity-owners", appConfig.ghl.pipelineId ?? ""],
  label: "Open opportunity owners lookup",
  fallback: () => ({}),
  load: async () => {
    const { opportunities, failed } = await searchPipelineOpportunityPages("open");
    if (failed) throw new GhlLookupError("GHL opportunity search failed");
    return Object.fromEntries(
      opportunities.flatMap((opportunity) =>
        opportunity.contact?.id
          ? [
              [
                opportunity.contact.id,
                {
                  id: opportunity.id,
                  contactName: opportunity.contact.name ?? opportunity.name,
                  assignedTo: opportunity.assignedTo,
                },
              ],
            ]
          : [],
      ),
    );
  },
});

function must<T>(
  what: string,
  result: { data: T[] | null; error: { message: string } | null },
): T[] {
  if (result.error) {
    throw new Error(`Unable to load ${what}: ${result.error.message}`);
  }
  return result.data ?? [];
}

const EVENT_COLUMNS =
  "id, status, ghl_contact_id, ghl_opportunity_id, ghl_snapshot, created_at, updated_at";

type EventRow = {
  id: string;
  status: string;
  ghl_contact_id: string | null;
  ghl_opportunity_id: string | null;
  ghl_snapshot: Json;
  created_at: string;
  updated_at: string;
};

async function loadEvents(
  column: "id" | "ghl_contact_id",
  values: string[],
): Promise<EventRow[]> {
  const supabase = createServiceRoleSupabaseClient();
  const unique = [...new Set(values)];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += ID_CHUNK) {
    chunks.push(unique.slice(i, i + ID_CHUNK));
  }
  const pages = await Promise.all(
    chunks.map((chunk) =>
      supabase.from("events").select(EVENT_COLUMNS).in(column, chunk),
    ),
  );
  return pages.flatMap((page) => must("notification events", page) as EventRow[]);
}

function toEvent(row: EventRow, today: string): NotificationEvent {
  const snapshot = parseGhlSnapshot(row.ghl_snapshot);
  const lastDay = snapshot.eventEndDate ?? snapshot.eventDate ?? null;
  return {
    id: row.id,
    name: snapshot.eventName ?? null,
    contactName: snapshot.contact?.name ?? null,
    opportunityId: row.ghl_opportunity_id,
    coordinatorName: snapshot.planner?.name ?? null,
    coordinatorEmail: snapshot.planner?.email ?? null,
    coordinatorGhlUserId: snapshot.planner?.id ?? null,
    active:
      row.status !== "archived" &&
      row.status !== "expired" &&
      (!lastDay || lastDay >= today),
    createdAt: row.created_at,
  };
}

export async function listNotifications(staff: StaffUser): Promise<{
  items: AdminNotification[];
  // The signed-in person's name, for the profile button.
  name: string | null;
}> {
  const supabase = createServiceRoleSupabaseClient();
  const now = new Date();
  const today = venueDay(now);

  const [self, replies, contracts, approvals, vendors, uploads, sections, facilitators] =
    await Promise.all([
      resolveCurrentCoordinator(staff.user.email),
      supabase
        .from("ghl_contact_replies")
        .select("ghl_contact_id, last_inbound_at, seen_at")
        .order("last_inbound_at", { ascending: false })
        .limit(REPLY_ROWS),
      supabase
        .from("event_contracts")
        .select(CONTRACT_COLUMNS)
        .in("status", ["approval", "rejected"]),
      supabase
        .from("integration_logs")
        .select("created_at, details")
        .eq("event_type", "contract_approved")
        .eq("status", "success")
        .gte("created_at", new Date(now.getTime() - APPROVED_FOR_MS).toISOString())
        .order("created_at", { ascending: true }),
      supabase
        .from("vendors")
        .select("event_id, created_at")
        .eq("metadata->>source", "client_portal")
        .eq("metadata->>status", "needs_review"),
      supabase
        .from("uploads")
        .select("event_id, uploaded_at")
        .eq("metadata->>source", "client_portal")
        .or("status.eq.needs_review,metadata->>status.eq.needs_review"),
      supabase
        .from("event_checklist_sections")
        .select("event_id, updated_at")
        .eq("status", "ready_for_review"),
      supabase
        .from("events")
        .select(EVENT_COLUMNS)
        .eq("ghl_snapshot->facilitator->>status", "needs_review"),
    ]);

  const unseen = must("replies", replies).filter(hasUnseenReply);

  // Approved lately, by contract; ascending order leaves the latest one.
  const approvedAt = new Map<string, string>();
  for (const log of must("contract approvals", approvals)) {
    const details = log.details as { contract_id?: unknown } | null;
    if (typeof details?.contract_id === "string") {
      approvedAt.set(details.contract_id, log.created_at);
    }
  }
  const approvedContracts =
    approvedAt.size > 0
      ? must(
          "approved contracts",
          await supabase
            .from("event_contracts")
            .select(CONTRACT_COLUMNS)
            .in("id", [...approvedAt.keys()])
            .in("status", ["sent", "viewed"]),
        )
      : [];
  const contractRows = [
    ...must("contracts", contracts),
    ...approvedContracts,
  ] as ContractRow[];

  const submissions: { type: ReviewType; eventId: string; at: string }[] = [
    ...must("vendors", vendors).map((row) => ({
      type: "vendor" as const,
      eventId: row.event_id as string,
      at: row.created_at as string,
    })),
    ...must("uploads", uploads).map((row) => ({
      type: "upload" as const,
      eventId: row.event_id as string,
      at: row.uploaded_at as string,
    })),
    ...must("checklist sections", sections).map((row) => ({
      type: "checklist" as const,
      eventId: row.event_id as string,
      at: row.updated_at as string,
    })),
  ];
  const facilitatorRows = must("facilitators", facilitators) as EventRow[];

  const [byId, byContact] = await Promise.all([
    loadEvents("id", [
      ...contractRows.map((row) => row.event_id),
      ...submissions.map((row) => row.eventId),
    ]),
    loadEvents(
      "ghl_contact_id",
      unseen.map((row) => row.ghl_contact_id),
    ),
  ]);
  const events = new Map(byId.map((row) => [row.id, toEvent(row, today)]));
  const contactEvents = new Map<string, NotificationEvent[]>();
  for (const row of byContact) {
    const contactId = row.ghl_contact_id as string;
    contactEvents.set(contactId, [
      ...(contactEvents.get(contactId) ?? []),
      toEvent(row, today),
    ]);
  }
  const owners = unseen.some((row) => !contactEvents.has(row.ghl_contact_id))
    ? await openOpportunityOwners()
    : {};

  const replyInputs: ReplyInput[] = unseen.map((row) => {
    const owner = owners[row.ghl_contact_id];
    return {
      contactId: row.ghl_contact_id,
      at: row.last_inbound_at,
      events: contactEvents.get(row.ghl_contact_id) ?? [],
      opportunity: owner
        ? {
            id: owner.id,
            contactName: owner.contactName,
            coordinatorGhlUserId: owner.assignedTo,
            coordinatorEmail: null,
            coordinatorName: null,
          }
        : null,
    };
  });

  const contractInputs: ContractInput[] = contractRows.flatMap((row) => {
    const event = events.get(row.event_id);
    return event
      ? [
          {
            id: row.id,
            name: row.name,
            status: row.status,
            createdBy: row.created_by,
            sentAt: row.sent_at,
            updatedAt: row.updated_at,
            rejectedAt: row.rejected_at,
            rejectedBy: row.rejected_by,
            approvedAt: approvedAt.get(row.id) ?? null,
            event,
          },
        ]
      : [];
  });

  const reviewInputs: ReviewInput[] = [
    ...submissions.flatMap(({ type, eventId, at }) => {
      const event = events.get(eventId);
      return event ? [{ type, at, event }] : [];
    }),
    ...facilitatorRows.map((row) => ({
      type: "facilitator" as const,
      at: row.updated_at,
      event: toEvent(row, today),
    })),
  ];

  // A manager viewing as a coordinator sees that coordinator's bell. A
  // coordinator browsing someone else's lists keeps their own.
  const me = staff.viewAs ?? self;
  return {
    items: buildNotifications(
      { replies: replyInputs, contracts: contractInputs, reviews: reviewInputs },
      {
        email: me?.email ?? null,
        manager: staff.role === "admin",
        owns: (owner) =>
          me !== null &&
          isCurrentCoordinatorsEvent(
            { ...owner, numberOfGuests: null, eventDate: null, eventType: null },
            me,
          ),
      },
    ),
    name: self?.name ?? null,
  };
}

const CONTRACT_COLUMNS =
  "id, event_id, name, status, created_by, sent_at, updated_at, rejected_at, rejected_by";

type ContractRow = {
  id: string;
  event_id: string;
  name: string;
  status: string;
  created_by: string | null;
  sent_at: string | null;
  updated_at: string;
  rejected_at: string | null;
  rejected_by: string | null;
};
