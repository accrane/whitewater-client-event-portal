import "server-only";

import {
  salesforceCalendarEvent,
  type SalesforceCalendarEvent,
} from "@/lib/salesforce/calendar-events";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

// Imported Salesforce events for the Events Calendar (rules in
// src/lib/salesforce/calendar-events.ts): booked ones whose days overlap
// [from, to] and that have no reservation yet. Never throws: a calendar
// without them still works, so a failed read logs and returns none.
export async function listSalesforceCalendarEvents({
  from,
  to,
}: {
  from: string;
  to: string | null;
}): Promise<SalesforceCalendarEvent[]> {
  const supabase = createServiceRoleSupabaseClient();
  try {
    let query = supabase
      .from("events")
      .select("id, ghl_snapshot")
      .eq("inquiry_source", "salesforce")
      .or(
        `ghl_snapshot->>eventDate.gte.${from},ghl_snapshot->>eventEndDate.gte.${from}`,
      );
    if (to) query = query.lte("ghl_snapshot->>eventDate", to);
    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const entries = (data ?? [])
      .map((row) => salesforceCalendarEvent(row as { id: string; ghl_snapshot: unknown }))
      .filter((entry): entry is SalesforceCalendarEvent => entry !== null);
    if (entries.length === 0) return [];

    // Booked rooms show as reservations instead.
    const ids = entries.map((entry) => entry.eventId);
    const withRooms = new Set<string>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data: rows, error: roomsError } = await supabase
        .from("reservations")
        .select("event_id")
        .in("event_id", ids.slice(i, i + 100));
      if (roomsError) throw new Error(roomsError.message);
      for (const row of rows ?? []) {
        const eventId = (row as { event_id: string | null }).event_id;
        if (eventId) withRooms.add(eventId);
      }
    }
    return entries
      .filter((entry) => !withRooms.has(entry.eventId))
      .sort((a, b) =>
        (a.startsAt ?? a.firstDay).localeCompare(b.startsAt ?? b.firstDay),
      );
  } catch (error) {
    console.error("Salesforce calendar events lookup failed", error);
    return [];
  }
}
