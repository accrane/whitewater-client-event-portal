// Imported Salesforce events on the Events Calendar (switch-over phase 1).
//
// An imported event has no reservations: Salesforce's facility names only
// partly match the portal's rooms, so the import books none. Until a
// coordinator books rooms for it on the Room Calendar, the Events Calendar
// shows it by its date and Salesforce rental times instead. Once it has a
// reservation, the reservation shows and this entry doesn't (the loader
// leaves those out).
//
// Import-free, so the rules are testable directly
// (tests/salesforce/calendar-events.test.mjs).

// The venue-local day (yyyy-MM-dd) and time of an instant. Same rules as
// venueDay / formatVenueTime in src/lib/dates/event-dates.ts (Whitewater is
// in Charlotte).
const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const timeFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
});

function venueDay(ms: number): string {
  return dayFormatter.format(new Date(ms));
}

function venueTime(ms: number): string {
  return timeFormatter.format(new Date(ms));
}

function nextDay(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, date + 1));
  return next.toISOString().slice(0, 10);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export type SalesforceCalendarEvent = {
  eventId: string;
  title: string;
  // The GHL user it was assigned to on import, or null (unassigned).
  coordinatorName: string | null;
  clientName: string | null;
  // Venue days, yyyy-MM-dd; lastDay is firstDay for a one-day event.
  firstDay: string;
  lastDay: string;
  // Salesforce rental times, when it has them (about a third do).
  // startsAt is the start instant (ISO), for ordering a day's events.
  startsAt: string | null;
  startTime: string | null;
  timeRange: string | null;
  facility: string | null;
};

// The calendar entry for one imported event, from its stored snapshot.
// null when it isn't a booked Salesforce event with a date: an opportunity
// that is no longer won stays off the calendar.
export function salesforceCalendarEvent(event: {
  id: string;
  ghl_snapshot: unknown;
}): SalesforceCalendarEvent | null {
  const snapshot = record(event.ghl_snapshot);
  const salesforce = record(snapshot?.salesforce);
  if (!snapshot || !salesforce || salesforce.won !== true) return null;

  const firstDay = text(snapshot.eventDate)?.slice(0, 10) ?? null;
  if (!firstDay || !DAY.test(firstDay)) return null;
  const endDay = text(snapshot.eventEndDate)?.slice(0, 10) ?? null;
  const lastDay = endDay && DAY.test(endDay) && endDay > firstDay ? endDay : firstDay;

  // Rental times only when they start on the event's own day; a mismatch
  // means Salesforce's times are for something else, so show none.
  const startMs = Date.parse(text(salesforce.rentalStart) ?? "");
  const endMs = Date.parse(text(salesforce.rentalEnd) ?? "");
  const timed = Number.isFinite(startMs) && venueDay(startMs) === firstDay;
  const startTime = timed ? venueTime(startMs) : null;
  const timeRange = timed
    ? Number.isFinite(endMs) && endMs > startMs
      ? `${startTime} – ${venueTime(endMs)}`
      : startTime
    : null;

  const planner = record(snapshot.planner);
  const contact = record(snapshot.contact);

  return {
    eventId: event.id,
    title: text(snapshot.eventName) ?? "Salesforce event",
    coordinatorName: text(planner?.name),
    clientName: text(contact?.name) ?? text(salesforce.accountName),
    firstDay,
    lastDay,
    startsAt: timed ? new Date(startMs).toISOString() : null,
    startTime,
    timeRange,
    facility: text(salesforce.facility),
  };
}

// Entries by the venue days they cover, clipped to [from, to].
export function salesforceEventsByDay(
  events: readonly SalesforceCalendarEvent[],
  from: string,
  to: string,
): Map<string, SalesforceCalendarEvent[]> {
  const byDay = new Map<string, SalesforceCalendarEvent[]>();
  for (const event of events) {
    for (
      let day = event.firstDay < from ? from : event.firstDay;
      day <= event.lastDay && day <= to;
      day = nextDay(day)
    ) {
      const bucket = byDay.get(day);
      if (bucket) bucket.push(event);
      else byDay.set(day, [event]);
    }
  }
  return byDay;
}

// Hides the Contracts tab: an event that came from Salesforce and isn't in
// GHL yet. Its contracts are in Salesforce (listed on Event Details), and a
// new PandaDoc contract needs the GHL contact the event doesn't have.
export function isSalesforceOnlyEvent(event: {
  sfOpportunityId: string | null;
  ghlOpportunityId: string | null;
}): boolean {
  return Boolean(event.sfOpportunityId) && !event.ghlOpportunityId;
}
