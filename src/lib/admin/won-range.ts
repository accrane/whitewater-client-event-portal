// Date-range rules for the Opportunities Won tab, kept import-free so the
// tests can run them directly. Ranges are on the event date (Date of
// Interest), yyyy-MM-dd strings compared as text.

export const WON_QUICK_RANGES = [
  { key: "6m", label: "Past 6 months", months: 6 },
  { key: "1y", label: "Past year", months: 12 },
] as const;

// What the tab shows when the address names no range: the past year, so the
// first view is short. "All time" is an explicit choice (range=all).
export const DEFAULT_WON_RANGE = "1y";

// Rows drawn before a "Show all" link; the rest stay one click away.
export const WON_ROWS_PER_VIEW = 200;

export type WonRange = {
  // "6m", "1y", "all", or null for a custom from/to.
  quickKey: string | null;
  from: string | null;
  to: string | null;
};

function isDay(value: string | null | undefined): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

// `today` is yyyy-MM-dd. Subtracting months clamps to the month's last day
// (Mar 31 minus 1 month is Feb 28/29), like date-fns subMonths.
export function subtractMonths(today: string, months: number): string {
  const [year, month, day] = today.split("-").map(Number);
  const total = year * 12 + (month - 1) - months;
  const targetYear = Math.floor(total / 12);
  const targetMonth = total % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const targetDay = Math.min(day, lastDay);
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonth + 1).padStart(2, "0")}-${String(targetDay).padStart(2, "0")}`;
}

// A custom from/to wins over a quick range; no range at all means the
// default (past year).
export function resolveWonRange(
  params: { range?: string; from?: string; to?: string },
  today: string,
): WonRange {
  const from = isDay(params.from) ? params.from : null;
  const to = isDay(params.to) ? params.to : null;
  if (from || to) return { quickKey: null, from, to };

  if (params.range === "all") return { quickKey: "all", from: null, to: null };
  const quick =
    WON_QUICK_RANGES.find((range) => range.key === params.range) ??
    WON_QUICK_RANGES.find((range) => range.key === DEFAULT_WON_RANGE)!;
  return {
    quickKey: quick.key,
    from: subtractMonths(today, quick.months),
    to: null,
  };
}

// Rows in the range, most recent event first; with no range, undated rows
// sink to the end (with a range they can't match).
export function filterWonRows<T extends { eventDate: string | null }>(
  rows: T[],
  range: Pick<WonRange, "from" | "to">,
): T[] {
  const filtering = Boolean(range.from || range.to);
  const kept = rows.filter((row) => {
    if (!filtering) return true;
    if (!row.eventDate) return false;
    if (range.from && row.eventDate < range.from) return false;
    if (range.to && row.eventDate > range.to) return false;
    return true;
  });
  return kept.sort((a, b) => {
    if (!a.eventDate) return b.eventDate ? 1 : 0;
    if (!b.eventDate) return -1;
    return b.eventDate < a.eventDate ? -1 : b.eventDate > a.eventDate ? 1 : 0;
  });
}
