import assert from "node:assert/strict";
import test from "node:test";

import {
  buildSalesforceEventSnapshot,
  isImportableOpportunity,
  matchSalesforceOwner,
  parseSalesforceInfo,
  salesforceContractState,
  salesforceDocumentStatusLabel,
  salesforceEndDay,
  salesforceEventName,
} from "../../src/lib/salesforce/event-import.ts";

const opportunity = {
  sf_id: "006A",
  name: "12.04.2026 Associate Staffing - Amanda Fahy",
  account_id: "001A",
  contact_id: "003A",
  stage_name: "Booked",
  amount: 0,
  event_date: "2026-12-04",
  head_count: 30,
  opportunity_type: "Corporate",
  is_won: true,
  owner_name: "Sarah Pence",
  raw: {
    Facility_Rental__c: "Wharf",
    Adventures__c: "Single Activity Pass - Group",
    Rental_Start__c: "2026-12-04T22:00:00.000+0000",
    Rental_End__c: "2026-12-05T00:00:00.000+0000",
  },
};

test("only won events from today on are imported", () => {
  assert.equal(isImportableOpportunity(opportunity, "2026-12-04"), true);
  assert.equal(isImportableOpportunity(opportunity, "2026-12-05"), false);
  assert.equal(isImportableOpportunity({ ...opportunity, is_won: false }, "2026-12-01"), false);
  assert.equal(isImportableOpportunity({ ...opportunity, event_date: null }, "2026-12-01"), false);
});

test("the leading date comes off the name", () => {
  assert.equal(salesforceEventName(opportunity.name, "Acme"), "Associate Staffing - Amanda Fahy");
  assert.equal(salesforceEventName("4/14/27 - Acme Field Trip", null), "Acme Field Trip");
  assert.equal(salesforceEventName("Acme Field Trip", null), "Acme Field Trip");
  assert.equal(salesforceEventName("12.04.2026", "Acme"), "Acme");
  assert.equal(salesforceEventName(null, null), "Salesforce event");
});

test("signed and paid come from the PandaDoc documents", () => {
  assert.deepEqual(salesforceContractState([{ status: "document.paid" }]), { signed: true, paid: true });
  assert.deepEqual(salesforceContractState([{ status: "document.waiting_pay" }]), { signed: true, paid: false });
  assert.deepEqual(salesforceContractState([{ status: "document.draft" }, { status: "document.voided" }]), { signed: false, paid: false });
  assert.deepEqual(salesforceContractState([]), { signed: false, paid: false });
});

test("the owner matches a GHL user by name, ignoring case and spacing", () => {
  const users = [{ id: "u1", name: "Sarah  Pence", email: "s@x" }, { id: "u2", name: "Cathy Bradley", email: null }];
  assert.equal(matchSalesforceOwner("sarah pence", users)?.id, "u1");
  assert.equal(matchSalesforceOwner("Logan Farrelly", users), null);
  assert.equal(matchSalesforceOwner(null, users), null);
});

test("an evening rental ending at midnight UTC stays one day; a rental into the next day adds an end day", () => {
  // 7 PM Eastern on Dec 4.
  assert.equal(salesforceEndDay("2026-12-04", "2026-12-05T00:00:00.000+0000"), null);
  // Ends at venue midnight: still Dec 4.
  assert.equal(salesforceEndDay("2026-12-04", "2026-12-05T05:00:00.000+0000"), null);
  // Ends 10 AM Eastern on Dec 6.
  assert.equal(salesforceEndDay("2026-12-04", "2026-12-06T15:00:00.000+0000"), "2026-12-06");
  assert.equal(salesforceEndDay("2026-12-04", null), null);
  assert.equal(salesforceEndDay("2026-12-04", "not a date"), null);
});

test("the snapshot carries the portal fields and the Salesforce block", () => {
  const snapshot = buildSalesforceEventSnapshot({
    opportunity,
    contact: { first_name: "Amanda", last_name: "Fahy", email: " amanda@example.com ", phone: null },
    accountName: "Associate Staffing",
    documents: [
      { pandadoc_uuid: "p1", name: "Contract", status: "document.paid", total: 1200, date_completed: "2026-11-04T16:00:00Z", is_deleted: false },
      { pandadoc_uuid: "p2", name: "Old", status: "document.voided", total: 900, date_completed: null, is_deleted: true },
    ],
    coordinator: { id: "u1", name: "Sarah Pence", email: "s@x" },
    now: "2026-12-04T22:00:00Z",
  });
  assert.equal(snapshot.eventName, "Associate Staffing - Amanda Fahy");
  assert.equal(snapshot.eventDate, "2026-12-04");
  assert.equal(snapshot.eventEndDate, undefined);
  assert.equal(snapshot.numberOfGuests, 30);
  assert.equal(snapshot.value, undefined);
  assert.deepEqual(snapshot.planner, { id: "u1", name: "Sarah Pence", email: "s@x", phone: null });
  assert.deepEqual(snapshot.contact, { name: "Amanda Fahy", email: "amanda@example.com", phone: null });
  const info = parseSalesforceInfo(snapshot.salesforce);
  assert.equal(info.opportunityId, "006A");
  assert.equal(info.facility, "Wharf");
  assert.equal(info.owner, "Sarah Pence");
  assert.equal(info.documents.length, 1);
  assert.equal(info.documents[0].status, "document.paid");
});

test("no coordinator match leaves the event unassigned", () => {
  const snapshot = buildSalesforceEventSnapshot({
    opportunity, contact: null, accountName: null, documents: [], coordinator: null, now: "x",
  });
  assert.equal(snapshot.planner, undefined);
  assert.equal(snapshot.contact, undefined);
});

test("a malformed block reads as nothing", () => {
  assert.equal(parseSalesforceInfo(null), null);
  assert.equal(parseSalesforceInfo({ stage: "Booked" }), null);
  assert.equal(parseSalesforceInfo([]), null);
});

test("document statuses read plainly", () => {
  assert.equal(salesforceDocumentStatusLabel("document.waiting_pay"), "Signed, payment due");
  assert.equal(salesforceDocumentStatusLabel("document.some_new_state"), "some new state");
  assert.equal(salesforceDocumentStatusLabel(null), "Unknown");
});

test("Salesforce facilities book the portal rooms of the same name", async () => {
  const { planSalesforceRooms } = await import("../../src/lib/salesforce/event-import.ts");
  const rooms = [
    { id: "r-a", name: "Room A" },
    { id: "r-w", name: "Wharf" },
    { id: "r-e", name: "Entire Conference Center" },
  ];
  const times = {
    rentalStart: "2026-12-12T00:00:00.000+0000",
    rentalEnd: "2026-12-12T04:00:00.000+0000",
  };

  const plan = planSalesforceRooms(
    { ...times, facility: "room a; Entire  Conference Center;The Wharf;Hawk Island;Room A" },
    rooms,
  );
  assert.deepEqual(plan.rooms.map((room) => room.id), ["r-a", "r-e", "r-w"]);
  assert.deepEqual(plan.unknown, ["Hawk Island"]);
  assert.equal(plan.start, "2026-12-12T00:00:00.000Z");
  assert.equal(plan.end, "2026-12-12T04:00:00.000Z");

  // Nothing without a facility or valid rental times.
  assert.equal(planSalesforceRooms({ ...times, facility: null }, rooms), null);
  assert.equal(planSalesforceRooms({ facility: "Wharf", rentalStart: null, rentalEnd: null }, rooms), null);
  assert.equal(
    planSalesforceRooms({ facility: "Wharf", rentalStart: times.rentalEnd, rentalEnd: times.rentalStart }, rooms),
    null,
  );
});
