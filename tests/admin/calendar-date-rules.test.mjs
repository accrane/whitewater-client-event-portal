import assert from "node:assert/strict";
import test from "node:test";

import {
  calendarDatesByDay,
  formatCalendarDateRange,
  MAX_CALENDAR_DATE_DAYS,
  parseCalendarDateInput,
} from "../../src/lib/admin/calendar-date-rules.ts";

test("parse: tidy input, single day when no end date", () => {
  const result = parseCalendarDateInput({
    title: "  Tuck Fest ",
    kind: "blackout",
    startDate: "2027-04-24",
    endDate: "",
    notes: "  ",
  });
  assert.deepEqual(result, {
    ok: true,
    value: { title: "Tuck Fest", kind: "blackout", startDate: "2027-04-24", endDate: "2027-04-24", notes: null },
  });
  assert.equal(parseCalendarDateInput({ title: "x", kind: "weird", startDate: "2027-04-24" }).value.kind, "blackout");
  assert.equal(parseCalendarDateInput({ title: "x", kind: "notice", startDate: "2027-04-24" }).value.kind, "notice");
});

test("parse: rejects bad input", () => {
  assert.equal(parseCalendarDateInput({ title: "", startDate: "2027-04-24" }).ok, false);
  assert.equal(parseCalendarDateInput({ title: "x", startDate: "2027-02-30" }).ok, false);
  assert.equal(parseCalendarDateInput({ title: "x", startDate: "2027-04-26", endDate: "2027-04-24" }).ok, false);
  const long = parseCalendarDateInput({ title: "x", startDate: "2027-01-01", endDate: "2028-01-01" });
  assert.equal(long.ok, false);
  assert.match(long.error, new RegExp(String(MAX_CALENDAR_DATE_DAYS)));
});

test("byDay: spreads over covered days, clipped to the range, blackouts first", () => {
  const fest = { id: "1", title: "Tuck Fest", kind: "blackout", startDate: "2027-04-24", endDate: "2027-04-26", notes: null, createdBy: null };
  const busy = { id: "2", title: "Busy Saturday", kind: "notice", startDate: "2027-04-24", endDate: "2027-04-24", notes: null, createdBy: null };
  const old = { id: "3", title: "Old", kind: "blackout", startDate: "2027-03-28", endDate: "2027-04-02", notes: null, createdBy: null };
  const byDay = calendarDatesByDay([busy, fest, old], "2027-04-01", "2027-04-30");
  assert.deepEqual(byDay.get("2027-04-24").map((d) => d.id), ["1", "2"]);
  assert.deepEqual(byDay.get("2027-04-26").map((d) => d.id), ["1"]);
  assert.equal(byDay.has("2027-04-27"), false);
  assert.deepEqual(byDay.get("2027-04-01").map((d) => d.id), ["3"]);
  assert.equal(byDay.has("2027-03-31"), false);
});

test("formatCalendarDateRange", () => {
  assert.equal(formatCalendarDateRange("2027-04-24", "2027-04-24", 2027), "Apr 24");
  assert.equal(formatCalendarDateRange("2027-04-24", "2027-04-26", 2027), "Apr 24–26");
  assert.equal(formatCalendarDateRange("2027-04-30", "2027-05-02", 2027), "Apr 30–May 2");
  assert.equal(formatCalendarDateRange("2027-04-24", "2027-04-26", 2026), "Apr 24–26, 2027");
  assert.equal(formatCalendarDateRange("2026-12-30", "2027-01-02"), "Dec 30, 2026–Jan 2, 2027");
});
