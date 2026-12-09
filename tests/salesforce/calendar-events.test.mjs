import assert from "node:assert/strict";
import test from "node:test";

import {
  isSalesforceOnlyEvent,
  salesforceCalendarEvent,
  salesforceEventsByDay,
} from "../../src/lib/salesforce/calendar-events.ts";

function snapshot(overrides = {}, salesforce = {}) {
  return {
    eventName: "Associate Staffing",
    eventDate: "2026-12-09",
    planner: { id: "u1", name: "Savannah Tinsley", email: null, phone: null },
    contact: { name: "Amanda Fahy", email: null, phone: null },
    salesforce: {
      opportunityId: "006A",
      won: true,
      accountName: "Acme",
      facility: "Room D",
      rentalStart: "2026-12-09T13:00:00.000+0000",
      rentalEnd: "2026-12-09T17:00:00.000+0000",
      ...salesforce,
    },
    ...overrides,
  };
}

const norm = (value) => value?.replace(/ /g, " ");

test("a booked event with rental times shows them in Charlotte time", () => {
  const entry = salesforceCalendarEvent({ id: "e1", ghl_snapshot: snapshot() });
  assert.equal(entry.eventId, "e1");
  assert.equal(entry.title, "Associate Staffing");
  assert.equal(entry.coordinatorName, "Savannah Tinsley");
  assert.equal(entry.clientName, "Amanda Fahy");
  assert.equal(entry.firstDay, "2026-12-09");
  assert.equal(entry.lastDay, "2026-12-09");
  assert.equal(norm(entry.startTime), "8:00 AM");
  assert.equal(norm(entry.timeRange), "8:00 AM – 12:00 PM");
  assert.equal(entry.startsAt, "2026-12-09T13:00:00.000Z");
  assert.equal(entry.facility, "Room D");
});

test("an evening rental that ends after midnight UTC stays on its venue day", () => {
  const entry = salesforceCalendarEvent({
    id: "e1",
    ghl_snapshot: snapshot(
      { eventDate: "2026-12-11" },
      {
        rentalStart: "2026-12-12T00:00:00.000+0000",
        rentalEnd: "2026-12-12T04:00:00.000+0000",
      },
    ),
  });
  assert.equal(norm(entry.timeRange), "7:00 PM – 11:00 PM");
});

test("no rental times, or times on another day, leave the time blank", () => {
  const none = salesforceCalendarEvent({
    id: "e1",
    ghl_snapshot: snapshot({}, { rentalStart: null, rentalEnd: null }),
  });
  assert.equal(none.startTime, null);
  assert.equal(none.timeRange, null);
  assert.equal(none.startsAt, null);
  const elsewhere = salesforceCalendarEvent({
    id: "e1",
    ghl_snapshot: snapshot({}, { rentalStart: "2026-11-01T13:00:00.000+0000" }),
  });
  assert.equal(elsewhere.timeRange, null);
});

test("unassigned and account-only events still show", () => {
  const entry = salesforceCalendarEvent({
    id: "e1",
    ghl_snapshot: snapshot({ planner: undefined, contact: undefined }),
  });
  assert.equal(entry.coordinatorName, null);
  assert.equal(entry.clientName, "Acme");
});

test("events no longer won, without a date, or not from Salesforce are left off", () => {
  assert.equal(
    salesforceCalendarEvent({ id: "e1", ghl_snapshot: snapshot({}, { won: false }) }),
    null,
  );
  assert.equal(
    salesforceCalendarEvent({ id: "e1", ghl_snapshot: snapshot({ eventDate: undefined }) }),
    null,
  );
  assert.equal(
    salesforceCalendarEvent({ id: "e1", ghl_snapshot: { eventDate: "2026-12-09" } }),
    null,
  );
  assert.equal(salesforceCalendarEvent({ id: "e1", ghl_snapshot: null }), null);
});

test("a multi-day event covers each day, clipped to the range", () => {
  const entry = salesforceCalendarEvent({
    id: "e1",
    ghl_snapshot: snapshot({ eventDate: "2026-11-29", eventEndDate: "2026-12-02" }),
  });
  assert.equal(entry.lastDay, "2026-12-02");
  const byDay = salesforceEventsByDay([entry], "2026-11-30", "2026-12-01");
  assert.deepEqual([...byDay.keys()], ["2026-11-30", "2026-12-01"]);
});

test("an end date before the start is ignored", () => {
  const entry = salesforceCalendarEvent({
    id: "e1",
    ghl_snapshot: snapshot({ eventEndDate: "2026-12-01" }),
  });
  assert.equal(entry.lastDay, "2026-12-09");
});

test("only Salesforce events not yet in GHL hide contracts", () => {
  assert.equal(isSalesforceOnlyEvent({ sfOpportunityId: "006A", ghlOpportunityId: null }), true);
  assert.equal(isSalesforceOnlyEvent({ sfOpportunityId: "006A", ghlOpportunityId: "o1" }), false);
  assert.equal(isSalesforceOnlyEvent({ sfOpportunityId: null, ghlOpportunityId: null }), false);
});
