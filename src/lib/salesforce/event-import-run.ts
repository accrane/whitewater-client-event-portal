import "server-only";

import { addEventReservation, listRooms } from "@/lib/admin/room-calendar";
import { venueDay } from "@/lib/dates/event-dates";
import { appConfig } from "@/lib/env";
import { logIntegrationEvent } from "@/lib/ghl/integration-log";
import { listGhlUsers } from "@/lib/ghl/location-data";
import {
  buildSalesforceEventSnapshot,
  buildSalesforceInfo,
  isImportableOpportunity,
  matchSalesforceOwner,
  planSalesforceRooms,
  type RoomOption,
  type SalesforceContactRow,
  type SalesforceDocumentRow,
  type SalesforceOpportunityRow,
} from "@/lib/salesforce/event-import";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

// Runs the Salesforce booked-events import (rules in ./event-import.ts) from
// the staged Salesforce tables, so run a pull first for fresh data.
//
// - A won opportunity dated today or later with no portal event becomes a
//   draft event (inquiry_source "salesforce", no GHL records).
// - An event already imported gets only its `salesforce` block refreshed:
//   anything a coordinator changed in the portal stays as they left it. That
//   includes events whose opportunity is no longer won (the block shows it).
// - An imported event that has since been moved into GHL is left alone.
// - A new event books its Salesforce facilities on the Room Calendar (rooms
//   are named as in Salesforce), as booked, for the Salesforce rental times.
//   A room already taken then is skipped and counted; so is a facility no
//   portal room carries. Re-running never re-books an existing event's rooms:
//   a coordinator may have changed them.

const BATCH = 100;

export type SalesforceImportPreview = {
  bookedAhead: number;
  alreadyImported: number;
  lastPulledAt: string | null;
};

export type SalesforceImportResult = {
  created: number;
  refreshed: number;
  noLongerBooked: number;
  unassigned: number;
  roomsBooked: number;
  // Rooms skipped because another booking holds them at that time.
  roomConflicts: number;
  // Salesforce facility names with no portal room.
  unknownFacilities: string[];
};

type OppRow = SalesforceOpportunityRow;

const OPP_COLUMNS =
  "sf_id, name, account_id, contact_id, stage_name, amount, event_date, head_count, opportunity_type, is_won, owner_name, raw";

async function inBatches<T>(
  ids: string[],
  read: (batch: string[]) => Promise<T[]>,
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += BATCH) {
    out.push(...(await read(ids.slice(i, i + BATCH))));
  }
  return out;
}

async function readBookedAhead(today: string): Promise<OppRow[]> {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("sf_opportunities")
    .select(OPP_COLUMNS)
    .eq("is_won", true)
    .gte("event_date", today)
    .order("event_date");
  if (error) throw new Error(`Couldn't read Salesforce opportunities: ${error.message}`);
  return ((data ?? []) as unknown as OppRow[]).filter((row) =>
    isImportableOpportunity(row, today),
  );
}

type ImportedEventRow = {
  id: string;
  sf_opportunity_id: string;
  ghl_opportunity_id: string | null;
  ghl_snapshot: Json;
};

async function readImportedEvents(): Promise<ImportedEventRow[]> {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("events")
    .select("id, sf_opportunity_id, ghl_opportunity_id, ghl_snapshot")
    .not("sf_opportunity_id", "is", null);
  if (error) throw new Error(`Couldn't read imported events: ${error.message}`);
  return (data ?? []) as unknown as ImportedEventRow[];
}

export async function getSalesforceImportPreview(): Promise<SalesforceImportPreview> {
  const supabase = createServiceRoleSupabaseClient();
  const [booked, imported, lastPull] = await Promise.all([
    readBookedAhead(venueDay(Date.now())),
    readImportedEvents(),
    supabase
      .from("sf_pull_runs")
      .select("finished_at")
      .eq("sf_object", "opportunity")
      .not("finished_at", "is", null)
      .order("finished_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const importedIds = new Set(imported.map((row) => row.sf_opportunity_id));
  return {
    bookedAhead: booked.length,
    alreadyImported: booked.filter((row) => importedIds.has(row.sf_id)).length,
    lastPulledAt:
      (lastPull.data as { finished_at: string | null } | null)?.finished_at ?? null,
  };
}

export async function importSalesforceBookedEvents({
  byEmail,
}: {
  byEmail: string | null;
}): Promise<SalesforceImportResult> {
  const supabase = createServiceRoleSupabaseClient();
  const locationId = appConfig.ghl.locationId;
  if (!locationId) throw new Error("GHL_LOCATION_ID is not configured.");

  const now = new Date().toISOString();
  const [booked, imported, users, roomRows] = await Promise.all([
    readBookedAhead(venueDay(Date.now())),
    readImportedEvents(),
    listGhlUsers(),
    listRooms(),
  ]);
  const rooms: RoomOption[] = roomRows.map((room) => ({ id: room.id, name: room.name }));
  const importedById = new Map(imported.map((row) => [row.sf_opportunity_id, row]));

  // Opportunities of every imported event too, so a cancelled one refreshes.
  const missingIds = imported
    .map((row) => row.sf_opportunity_id)
    .filter((id) => !booked.some((row) => row.sf_id === id));
  const others = await inBatches(missingIds, async (batch) => {
    const { data, error } = await supabase
      .from("sf_opportunities")
      .select(OPP_COLUMNS)
      .in("sf_id", batch);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as OppRow[];
  });
  const opportunities = [...booked, ...others];
  const oppIds = opportunities.map((row) => row.sf_id);

  const contactIds = [
    ...new Set(booked.map((row) => row.contact_id).filter((id): id is string => Boolean(id))),
  ];
  const accountIds = [
    ...new Set(
      opportunities.map((row) => row.account_id).filter((id): id is string => Boolean(id)),
    ),
  ];

  const [contacts, accounts, documents] = await Promise.all([
    inBatches(contactIds, async (batch) => {
      const { data, error } = await supabase
        .from("sf_contacts")
        .select("sf_id, first_name, last_name, email, phone")
        .in("sf_id", batch);
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as (SalesforceContactRow & { sf_id: string })[];
    }),
    inBatches(accountIds, async (batch) => {
      const { data, error } = await supabase
        .from("sf_accounts")
        .select("sf_id, name")
        .in("sf_id", batch);
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as { sf_id: string; name: string | null }[];
    }),
    inBatches(oppIds, async (batch) => {
      const { data, error } = await supabase
        .from("sf_pandadoc_documents")
        .select("opportunity_id, pandadoc_uuid, name, status, total, date_completed, is_deleted, sf_created_at")
        .in("opportunity_id", batch)
        .order("sf_created_at");
      if (error) throw new Error(error.message);
      return (data ?? []) as unknown as (SalesforceDocumentRow & { opportunity_id: string })[];
    }),
  ]);

  const contactById = new Map(contacts.map((row) => [row.sf_id, row]));
  const accountName = new Map(accounts.map((row) => [row.sf_id, row.name]));
  const docsByOpp = new Map<string, SalesforceDocumentRow[]>();
  for (const doc of documents) {
    const list = docsByOpp.get(doc.opportunity_id) ?? [];
    list.push(doc);
    docsByOpp.set(doc.opportunity_id, list);
  }

  const result: SalesforceImportResult = {
    created: 0,
    refreshed: 0,
    noLongerBooked: 0,
    unassigned: 0,
    roomsBooked: 0,
    roomConflicts: 0,
    unknownFacilities: [],
  };
  const errors: string[] = [];
  const conflicts: string[] = [];

  for (const opportunity of opportunities) {
    const existing = importedById.get(opportunity.sf_id);
    const docs = docsByOpp.get(opportunity.sf_id) ?? [];
    const account = opportunity.account_id
      ? (accountName.get(opportunity.account_id) ?? null)
      : null;

    if (existing) {
      // Moved into GHL: the GHL sync owns it now.
      if (existing.ghl_opportunity_id) continue;
      const snapshot =
        existing.ghl_snapshot && typeof existing.ghl_snapshot === "object" &&
        !Array.isArray(existing.ghl_snapshot)
          ? (existing.ghl_snapshot as Record<string, Json | undefined>)
          : {};
      const info = buildSalesforceInfo({ opportunity, accountName: account, documents: docs, now });
      const { error } = await supabase
        .from("events")
        .update({
          ghl_snapshot: JSON.parse(JSON.stringify({ ...snapshot, salesforce: info })),
        } as never)
        .eq("id", existing.id);
      if (error) {
        errors.push(`${opportunity.sf_id}: ${error.message}`);
        continue;
      }
      result.refreshed += 1;
      if (!opportunity.is_won) result.noLongerBooked += 1;
      continue;
    }

    const coordinator = matchSalesforceOwner(opportunity.owner_name, users);
    if (!coordinator) result.unassigned += 1;
    const snapshot = buildSalesforceEventSnapshot({
      opportunity,
      contact: opportunity.contact_id
        ? (contactById.get(opportunity.contact_id) ?? null)
        : null,
      accountName: account,
      documents: docs,
      coordinator: coordinator
        ? { id: coordinator.id, name: coordinator.name, email: coordinator.email }
        : null,
      now,
    });
    const { data: inserted, error } = await supabase
      .from("events")
      .insert({
        ghl_location_id: locationId,
        status: "draft",
        inquiry_source: "salesforce",
        sf_opportunity_id: opportunity.sf_id,
        ghl_snapshot: JSON.parse(JSON.stringify(snapshot)),
      } as never)
      .select("id")
      .single();
    if (error || !inserted) {
      errors.push(`${opportunity.sf_id}: ${error?.message ?? "no event returned"}`);
      continue;
    }
    result.created += 1;

    const plan = planSalesforceRooms(
      buildSalesforceInfo({ opportunity, accountName: account, documents: docs, now }),
      rooms,
    );
    if (!plan) continue;
    for (const name of plan.unknown) {
      if (!result.unknownFacilities.includes(name)) result.unknownFacilities.push(name);
    }
    for (const room of plan.rooms) {
      try {
        const booking = await addEventReservation({
          eventId: (inserted as { id: string }).id,
          roomId: room.id,
          title: String(snapshot.eventName ?? "Salesforce event"),
          coordinatorName: coordinator?.name ?? null,
          start: plan.start,
          end: plan.end,
          createdBy: byEmail,
          status: "booked",
        });
        if (booking.ok) result.roomsBooked += 1;
        else {
          result.roomConflicts += 1;
          conflicts.push(
            `${snapshot.eventName} (${opportunity.event_date?.slice(0, 10)}): ${room.name}${
              booking.conflict ? ` held by ${booking.conflict.title}` : ""
            }`,
          );
        }
      } catch (err) {
        errors.push(
          `${opportunity.sf_id} (${room.name}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  await logIntegrationEvent({
    direction: "SALESFORCE_TO_PORTAL",
    eventType: "salesforce_event_import",
    ghlLocationId: locationId,
    status: errors.length ? "warning" : "success",
    message: `Salesforce import: ${result.created} new events, ${result.refreshed} refreshed, ${result.roomsBooked} rooms booked${
      errors.length ? `, ${errors.length} failed` : ""
    }.`,
    details: {
      ...result,
      by: byEmail,
      roomConflictEvents: conflicts.slice(0, 50),
      errors: errors.slice(0, 20),
    },
  });

  if (errors.length && result.created + result.refreshed === 0) {
    throw new Error(`The import failed: ${errors[0]}`);
  }
  return result;
}
