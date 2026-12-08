// Calendar dates (festivals, blackout dates) on the Events Calendar: input
// checks and the day-by-day spread the month grid needs. Kept free of app
// imports so the node test runner can load it directly
// (tests/admin/calendar-date-rules.test.mjs).

export type CalendarDateKind = "blackout" | "notice";

export type CalendarDate = {
  id: string;
  title: string;
  kind: CalendarDateKind;
  // Venue calendar days, YYYY-MM-DD, end inclusive.
  startDate: string;
  endDate: string;
  notes: string | null;
  createdBy: string | null;
};

export const CALENDAR_DATE_KIND_LABELS: Record<CalendarDateKind, string> = {
  blackout: "Blackout: don't book groups",
  notice: "Heads-up: groups can still book",
};

// The longest span one entry may cover; a typo in the year shouldn't paint a
// band across every month of the calendar.
export const MAX_CALENDAR_DATE_DAYS = 62;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isRealDay(value: string): boolean {
  if (!DAY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function dayNumber(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

function dayFromNumber(value: number): string {
  return new Date(value * 86_400_000).toISOString().slice(0, 10);
}

export type CalendarDateInput = {
  title: string;
  kind: CalendarDateKind;
  startDate: string;
  endDate: string;
  notes: string | null;
};

// Checks and tidies what the add/edit form sent. A missing end date means a
// single day.
export function parseCalendarDateInput(raw: {
  title?: unknown;
  kind?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  notes?: unknown;
}): { ok: true; value: CalendarDateInput } | { ok: false; error: string } {
  const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 120) : "";
  if (!title) return { ok: false, error: "Give it a name, like Tuck Fest." };

  const kind: CalendarDateKind = raw.kind === "notice" ? "notice" : "blackout";

  const startDate = typeof raw.startDate === "string" ? raw.startDate.trim() : "";
  if (!isRealDay(startDate)) return { ok: false, error: "Pick a start date." };
  const endRaw = typeof raw.endDate === "string" ? raw.endDate.trim() : "";
  const endDate = endRaw || startDate;
  if (!isRealDay(endDate)) return { ok: false, error: "The end date isn't a real date." };
  if (endDate < startDate) {
    return { ok: false, error: "The end date is before the start date." };
  }
  if (dayNumber(endDate) - dayNumber(startDate) + 1 > MAX_CALENDAR_DATE_DAYS) {
    return {
      ok: false,
      error: `That's more than ${MAX_CALENDAR_DATE_DAYS} days. Check the dates, or add it in parts.`,
    };
  }

  const notes =
    typeof raw.notes === "string" && raw.notes.trim()
      ? raw.notes.trim().slice(0, 2000)
      : null;

  return { ok: true, value: { title, kind, startDate, endDate, notes } };
}

// Each day from `from` to `to` (inclusive) with the calendar dates covering
// it, blackouts first, then by start date and title.
export function calendarDatesByDay(
  dates: readonly CalendarDate[],
  from: string,
  to: string,
): Map<string, CalendarDate[]> {
  const byDay = new Map<string, CalendarDate[]>();
  const sorted = [...dates].sort(
    (a, b) =>
      (a.kind === b.kind ? 0 : a.kind === "blackout" ? -1 : 1) ||
      a.startDate.localeCompare(b.startDate) ||
      a.title.localeCompare(b.title),
  );
  const first = dayNumber(from);
  const last = dayNumber(to);
  for (const date of sorted) {
    const start = Math.max(first, dayNumber(date.startDate));
    const end = Math.min(last, dayNumber(date.endDate));
    for (let day = start; day <= end; day++) {
      const key = dayFromNumber(day);
      const bucket = byDay.get(key);
      if (bucket) bucket.push(date);
      else byDay.set(key, [date]);
    }
  }
  return byDay;
}

// "Apr 24" or "Apr 24–26" or "Apr 30–May 2" (year added when it differs
// from `currentYear`).
export function formatCalendarDateRange(
  startDate: string,
  endDate: string,
  currentYear?: number,
): string {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const [sy, sm, sd] = startDate.split("-").map(Number);
  const [ey, em, ed] = endDate.split("-").map(Number);
  const year = (value: number) =>
    currentYear !== undefined && value !== currentYear ? `, ${value}` : "";
  const start = `${months[sm - 1]} ${sd}`;
  if (startDate === endDate) return `${start}${year(sy)}`;
  if (sy !== ey) return `${start}, ${sy}–${months[em - 1]} ${ed}, ${ey}`;
  if (sm === em) return `${start}–${ed}${year(sy)}`;
  return `${start}–${months[em - 1]} ${ed}${year(sy)}`;
}
