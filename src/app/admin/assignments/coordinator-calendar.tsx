import {
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";

import type { CalendarDate } from "@/lib/admin/calendar-date-rules";
import type { UpcomingAssignment } from "@/lib/admin/room-calendar";
import type { SalesforceCalendarEvent } from "@/lib/salesforce/calendar-events";
import {
  addDays,
  formatVenueTime,
  formatVenueTimeRange,
  venueDay,
} from "@/lib/dates/event-dates";

import { CalendarDateBand } from "./calendar-dates";
import { EventDayChip, type EventDaySummary } from "./event-day-chip";

// Month calendar for Coordinator Assignments. Server-rendered: month navigation
// and the coordinator filter are plain links (?month=YYYY-MM&coordinators=a,b), so
// the page needs no client state and a URL always reproduces the view.
//
// Color means coordinator here (the Room Calendar colors by room). A day shows
// one chip per event, not per room; the rooms are listed in the chip's
// pop-up. A chip is faded/dashed only when every room is still held, the
// same treatment the column cards use.
//
// Days and times are the venue's (Charlotte), never the server's clock: the
// page renders on Vercel, where the clock is UTC, and formatting there would
// put every event five hours late (and evening events on the next day).

export type CoordinatorSwatch = {
  name: string;
  color: string;
  // Assignments in the visible month, before the coordinator filter — shown on
  // the chip so the row doubles as a workload glance.
  count: number;
};

// White text sits on it, so darker than the Opportunities board's grey.
export const UNASSIGNED_COLOR = "#64748b";
// The legend's name for events with no coordinator.
export const UNASSIGNED_NAME = "Unassigned";

// Grid bounds for a month: full weeks, Sunday first, so leading/trailing
// days from the neighboring months fill the corners.
export function monthGridRange(month: Date): { start: Date; end: Date } {
  return {
    start: startOfWeek(startOfMonth(month), { weekStartsOn: 0 }),
    end: endOfWeek(endOfMonth(month), { weekStartsOn: 0 }),
  };
}

// Today at the venue, as a calendar date (local midnight), so "this month"
// and the Today button don't jump ahead after 7 PM Eastern on a UTC server.
export function venueToday(): Date {
  const [year, month, day] = venueDay(new Date()).split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function parseMonthParam(value: string | undefined): Date {
  const match = value?.match(/^(\d{4})-(\d{2})$/);
  if (!match) return startOfMonth(venueToday());
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  if (monthIndex < 0 || monthIndex > 11) return startOfMonth(venueToday());
  return new Date(year, monthIndex, 1);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function CoordinatorMonthCalendar({
  assignments,
  colorByCoordinator,
  month,
  coordinatorNameOf,
  calendarDatesByDay,
  salesforceByDay,
}: {
  assignments: UpcomingAssignment[];
  colorByCoordinator: Map<string, string>;
  month: Date;
  coordinatorNameOf: (assignment: UpcomingAssignment) => string;
  // Festival/blackout dates covering each day (calendarDatesByDay), drawn
  // as bands above the day's events; a blackout day is tinted too.
  calendarDatesByDay?: Map<string, CalendarDate[]>;
  // Imported Salesforce events with no rooms yet (salesforceEventsByDay),
  // one chip per day they cover.
  salesforceByDay?: Map<string, SalesforceCalendarEvent[]>;
}) {
  const { start, end } = monthGridRange(month);
  const days = eachDayOfInterval({ start, end });
  const gridFirst = format(start, "yyyy-MM-dd");
  const gridLast = format(end, "yyyy-MM-dd");
  const today = venueDay(new Date());

  // An event that spans midnight appears on every day it covers. One that
  // ends exactly at midnight doesn't reach the next day.
  const byDay = new Map<string, UpcomingAssignment[]>();
  for (const assignment of assignments) {
    const first = venueDay(assignment.start_datetime);
    const endMs = new Date(assignment.end_datetime).getTime();
    const lastCovered = venueDay(endMs - 1);
    const last = lastCovered < first ? first : lastCovered;
    for (
      let key = first < gridFirst ? gridFirst : first;
      key <= last && key <= gridLast;
      key = addDays(key, 1)
    ) {
      const bucket = byDay.get(key);
      if (bucket) bucket.push(assignment);
      else byDay.set(key, [assignment]);
    }
  }
  for (const bucket of byDay.values()) {
    bucket.sort((a, b) => a.start_datetime.localeCompare(b.start_datetime));
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <div className="min-w-[840px]">
        <div className="grid grid-cols-7 border-b border-slate-200">
          {WEEKDAYS.map((weekday) => (
            <div
              className="px-2 py-2 text-center type-label text-slate-500"
              key={weekday}
            >
              {weekday}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((day, index) => {
            const key = format(day, "yyyy-MM-dd");
            const items = byDay.get(key) ?? [];
            const marked = calendarDatesByDay?.get(key) ?? [];
            const blackout = marked.some((date) => date.kind === "blackout");
            const events = [
              ...groupByEvent(items, day, colorByCoordinator, coordinatorNameOf),
              ...salesforceSummaries(
                salesforceByDay?.get(key) ?? [],
                day,
                colorByCoordinator,
              ),
            ]
              .sort((a, b) => a.sortKey.localeCompare(b.sortKey))
              .map(({ summary }) => summary);
            const inMonth = isSameMonth(day, month);
            const isToday = key === today;
            const lastColumn = index % 7 === 6;
            const lastRow = index >= days.length - 7;

            return (
              <div
                className={`min-h-28 p-1.5 ${lastColumn ? "" : "border-r"} ${
                  lastRow ? "" : "border-b"
                } border-slate-200 ${
                  blackout
                    ? inMonth
                      ? "bg-rose-50/60"
                      : "bg-rose-50/30"
                    : inMonth
                      ? "bg-white"
                      : "bg-slate-50"
                }`}
                key={key}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-semibold ${
                      isToday
                        ? "bg-[var(--brand)] text-[var(--brand-foreground)]"
                        : inMonth
                          ? "text-slate-700"
                          : "text-slate-400"
                    }`}
                  >
                    {format(day, "d")}
                  </span>
                  {events.length > 0 ? (
                    <span className="text-[11px] font-medium text-slate-400">
                      {events.length}
                    </span>
                  ) : null}
                </div>
                <div className="mt-1 space-y-1">
                  {marked.map((date) => (
                    <CalendarDateBand date={date} key={date.id} />
                  ))}
                  {events.map((summary) => (
                    <EventDayChip key={summary.key} summary={summary} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Reservations for one day, collapsed to one summary per event. Linked
// reservations group by portal event id; unlinked ones group by title and
// coordinator, which is how a multi-room booking made from the Room Calendar
// looks before it's tied to an event.
function groupByEvent(
  items: UpcomingAssignment[],
  day: Date,
  colorByCoordinator: Map<string, string>,
  coordinatorNameOf: (assignment: UpcomingAssignment) => string,
): { sortKey: string; summary: EventDaySummary }[] {
  const groups = new Map<string, { summary: EventDaySummary; rows: UpcomingAssignment[] }>();

  for (const assignment of items) {
    const coordinatorName = coordinatorNameOf(assignment);
    const groupKey = assignment.event_id
      ? `event:${assignment.event_id}`
      : `title:${assignment.title.trim().toLowerCase()}|${coordinatorName}`;
    const existing = groups.get(groupKey);
    if (existing) {
      existing.rows.push(assignment);
      continue;
    }
    groups.set(groupKey, {
      rows: [assignment],
      summary: {
        key: `${groupKey}|${format(day, "yyyy-MM-dd")}`,
        title: assignment.title,
        coordinatorName,
        color: colorByCoordinator.get(coordinatorName) ?? UNASSIGNED_COLOR,
        eventId: assignment.event_id,
        clientName: assignment.client_name,
        dateLabel: format(day, "EEEE, MMM d, yyyy"),
        timeLabel: "",
        rooms: [],
        allHeld: true,
      },
    });
  }

  return [...groups.values()].map(({ summary, rows }) => {
    const earliest = rows.reduce((min, row) =>
      row.start_datetime < min.start_datetime ? row : min,
    );
    const startsToday =
      venueDay(earliest.start_datetime) === format(day, "yyyy-MM-dd");
    return {
      // A day's chips run by start time; one carried over from the day
      // before ("cont.") comes first.
      sortKey: startsToday ? earliest.start_datetime : "",
      summary: {
        ...summary,
        timeLabel: startsToday
          ? formatVenueTime(earliest.start_datetime)
          : "cont.",
        allHeld: rows.every((row) => row.status === "held"),
        rooms: rows
          .map((row) => ({
            id: row.id,
            roomName: row.rooms?.name ?? "No room",
            roomColor: row.rooms?.color ?? "#64748b",
            timeRange: formatVenueTimeRange(row.start_datetime, row.end_datetime),
            status: row.status,
          }))
          .sort((a, b) => a.roomName.localeCompare(b.roomName)),
      },
    };
  });
}

// Imported Salesforce events on one day. No rooms: the chip says
// "Salesforce" and its pop-up shows the rental time and facility. One
// without rental times sorts first, like an all-day event.
function salesforceSummaries(
  events: readonly SalesforceCalendarEvent[],
  day: Date,
  colorByCoordinator: Map<string, string>,
): { sortKey: string; summary: EventDaySummary }[] {
  const key = format(day, "yyyy-MM-dd");
  return events.map((event) => {
    const coordinatorName = event.coordinatorName ?? UNASSIGNED_NAME;
    const firstDay = key === event.firstDay;
    return {
      sortKey: firstDay && event.startsAt ? event.startsAt : "",
      summary: {
        key: `salesforce:${event.eventId}|${key}`,
        title: event.title,
        coordinatorName,
        color: colorByCoordinator.get(coordinatorName) ?? UNASSIGNED_COLOR,
        eventId: event.eventId,
        clientName: event.clientName,
        dateLabel: format(day, "EEEE, MMM d, yyyy"),
        timeLabel: firstDay ? (event.startTime ?? "") : "cont.",
        rooms: [],
        allHeld: false,
        salesforce: { timeRange: event.timeRange, facility: event.facility },
      },
    };
  });
}
