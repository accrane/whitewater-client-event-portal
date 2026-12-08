"use client";

import { format } from "date-fns";
import Link from "next/link";
import { useEffect, useState } from "react";

import {
  CALENDAR_DATE_KIND_LABELS,
  formatCalendarDateRange,
  type CalendarDate,
} from "@/lib/admin/calendar-date-rules";

// Festival and blackout dates falling in the Room Calendar's visible day or
// week, shown above the grid so nobody books a group into Tuck Fest. They're
// added and edited on the Events Calendar; this only reads them. A failed
// read shows nothing rather than an error: the grid still works.
export function CalendarDatesNotice({ start, end }: { start: Date; end: Date }) {
  const from = format(start, "yyyy-MM-dd");
  const to = format(end, "yyyy-MM-dd");
  const [loaded, setLoaded] = useState<{ key: string; dates: CalendarDate[] } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/calendar/calendar-dates?from=${from}&to=${to}`)
      .then((res) => (res.ok ? res.json() : { dates: [] }))
      .then((data: { dates?: CalendarDate[] }) => {
        if (!cancelled) setLoaded({ key: `${from}|${to}`, dates: data.dates ?? [] });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key: `${from}|${to}`, dates: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  const dates = loaded?.key === `${from}|${to}` ? loaded.dates : [];
  if (dates.length === 0) return null;
  const blackout = dates.some((date) => date.kind === "blackout");

  return (
    <div
      className={`flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border px-3 py-2 text-sm ${
        blackout
          ? "border-rose-200 bg-rose-50 text-rose-900"
          : "border-amber-200 bg-amber-50 text-amber-900"
      }`}
      role="status"
    >
      {dates.map((date) => (
        <span key={date.id}>
          <strong>{date.title}</strong>, {formatCalendarDateRange(date.startDate, date.endDate)}:{" "}
          {CALENDAR_DATE_KIND_LABELS[date.kind]}
          {date.notes ? <span className="opacity-80"> ({date.notes})</span> : null}
        </span>
      ))}
      <Link
        className="ml-auto text-xs font-semibold underline-offset-2 hover:underline"
        href={`/admin/assignments?month=${from.slice(0, 7)}`}
      >
        Events Calendar
      </Link>
    </div>
  );
}
