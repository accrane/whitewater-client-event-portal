import assert from "node:assert/strict";
import test from "node:test";

import { INQUIRY_FIELD_IDS } from "../../src/lib/ghl/inquiry-fields.ts";
import {
  OPPORTUNITY_SNAPSHOT_FIELD_KEYS as KEYS,
  buildSyncedSnapshot,
} from "../../src/lib/ghl/opportunity-snapshot.ts";
import {
  buildCustomFieldUpdates,
  isMissingOpportunityResponse,
} from "../../src/lib/ghl/opportunity-payloads.ts";

// This location's field ids, one per key ("f-" + the key's last part).
const fieldIndex = new Map(
  Object.values(KEYS).map((key) => [key, `f-${key.split(".")[1]}`]),
);
const field = (key, value) => ({ id: fieldIndex.get(key), ...value });

const users = [
  { id: "u1", name: "Casey Coordinator", email: "casey@x.com", role: "user" },
];

function opportunity(overrides = {}) {
  return {
    name: "Pat Smith",
    assignedTo: null,
    monetaryValue: 0,
    customFields: [],
    ...overrides,
  };
}

function build(overrides = {}) {
  return buildSyncedSnapshot({
    existingSnapshot: null,
    opportunity: opportunity(),
    fieldIndex,
    users,
    contact: null,
    ...overrides,
  });
}

test("custom fields map onto the snapshot", () => {
  const { snapshot } = build({
    opportunity: opportunity({
      monetaryValue: 4200,
      customFields: [
        field(KEYS.groupEventName, { fieldValueString: "Acme Retreat" }),
        field(KEYS.inquiryType, { fieldValueString: "Corporate" }),
        field(KEYS.numberOfGuests, { fieldValue: "45" }),
        field(KEYS.activityPassCount, { fieldValue: 40 }),
        field(KEYS.numberOfParkingPasses, { fieldValue: "abc" }),
        field(KEYS.proposalLink, { fieldValueString: "https://p/1" }),
        { id: INQUIRY_FIELD_IDS.companyName, fieldValueString: "Acme Inc" },
      ],
    }),
  });
  assert.equal(snapshot.eventName, "Acme Retreat");
  assert.equal(snapshot.eventType, "Corporate");
  assert.equal(snapshot.companyName, "Acme Inc");
  assert.equal(snapshot.value, 4200);
  assert.equal(snapshot.numberOfGuests, 45);
  assert.equal(snapshot.activityPassCount, 40);
  assert.equal(snapshot.numberOfParkingPasses, null);
  assert.equal(snapshot.numberOfStorageBins, null);
  assert.deepEqual(snapshot.links, { proposal: "https://p/1", revisedProposal: null });
});

test("the event name falls back to the opportunity name", () => {
  assert.equal(build().snapshot.eventName, "Pat Smith");
  assert.equal(
    build({ opportunity: opportunity({ name: null }), existingSnapshot: { eventName: "Kept" } })
      .snapshot.eventName,
    "Kept",
  );
});

test("a value of 0 means unset and reads as blank", () => {
  assert.equal(build().snapshot.value, null);
  assert.equal(build({ opportunity: opportunity({ monetaryValue: null }) }).snapshot.value, null);
});

test("the company comes from the inquiry form, else the contact", () => {
  const contact = { name: "Pat", email: "pat@x.com", phone: null, companyName: "Contact Co" };
  const { snapshot } = build({ contact });
  assert.equal(snapshot.companyName, "Contact Co");
  assert.deepEqual(snapshot.contact, { name: "Pat", email: "pat@x.com", phone: null });
});

test("the assigned GHL user becomes the planner; an unknown one changes nothing", () => {
  const planner = build({ opportunity: opportunity({ assignedTo: "u1" }) }).snapshot.planner;
  assert.deepEqual(planner, { id: "u1", name: "Casey Coordinator", email: "casey@x.com", phone: null });

  const existing = { planner: { id: "old", name: "Old", email: null, phone: null } };
  assert.deepEqual(
    build({ existingSnapshot: existing, opportunity: opportunity({ assignedTo: "gone" }) })
      .snapshot.planner,
    existing.planner,
  );
});

test("Revised Proposal Link is only read once the field exists in GHL", () => {
  const withoutRevised = new Map(fieldIndex);
  withoutRevised.delete(KEYS.revisedProposalLink);
  const { snapshot } = build({
    fieldIndex: withoutRevised,
    existingSnapshot: { links: { revisedProposal: "https://p/2", other: "x" } },
  });
  assert.deepEqual(snapshot.links, { revisedProposal: "https://p/2", other: "x", proposal: null });
});

test("a blanked proposal link in GHL blanks it here", () => {
  const { snapshot } = build({ existingSnapshot: { links: { proposal: "https://p/1" } } });
  assert.equal(snapshot.links.proposal, null);
});

test("a moved Date of Interest keeps a multi-day event's length", () => {
  const result = build({
    existingSnapshot: { eventDate: "2026-06-01", eventEndDate: "2026-06-03" },
    opportunity: opportunity({
      customFields: [field(KEYS.dateOfInterest, { fieldValueDate: Date.UTC(2026, 6, 10) })],
    }),
  });
  assert.equal(result.dateChanged, true);
  assert.equal(result.previousDate, "2026-06-01");
  assert.equal(result.snapshot.eventDate, "2026-07-10");
  assert.equal(result.snapshot.eventEndDate, "2026-07-12");
});

test("an unchanged date leaves the end alone; a missing one keeps the stored date", () => {
  const same = build({
    existingSnapshot: { eventDate: "2026-06-01", eventEndDate: "2026-06-03" },
    opportunity: opportunity({
      customFields: [field(KEYS.dateOfInterest, { fieldValueString: "2026-06-01" })],
    }),
  });
  assert.equal(same.dateChanged, false);
  assert.equal(same.snapshot.eventEndDate, "2026-06-03");

  const missing = build({ existingSnapshot: { eventDate: "2026-06-01" } });
  assert.equal(missing.dateChanged, false);
  assert.equal(missing.snapshot.eventDate, "2026-06-01");
});

test("the first fill of an empty date counts as a change with no previous date", () => {
  const result = build({
    opportunity: opportunity({
      customFields: [field(KEYS.dateOfInterest, { fieldValueString: "2026-08-01" })],
    }),
  });
  assert.equal(result.dateChanged, true);
  assert.equal(result.previousDate, null);
  assert.equal(result.snapshot.eventDate, "2026-08-01");
});

test("app edits write only the custom fields this GHL location has", () => {
  const keys = { guests: "opportunity.number_of_guests", bins: "opportunity.missing_field" };
  const index = new Map([["opportunity.number_of_guests", "f1"]]);
  assert.deepEqual(buildCustomFieldUpdates(keys, index, { guests: 12, bins: 3 }), [
    { id: "f1", field_value: "12" },
  ]);
  assert.deepEqual(buildCustomFieldUpdates(keys, index, { guests: null, bins: null }), [
    { id: "f1", field_value: "" },
  ]);
  assert.deepEqual(buildCustomFieldUpdates(keys, new Map(), { guests: 1, bins: 1 }), []);
  assert.deepEqual(
    buildCustomFieldUpdates({ name: "opportunity.facilitator_name" }, new Map([["opportunity.facilitator_name", "f9"]]), { name: "Jo" }),
    [{ id: "f9", field_value: "Jo" }],
  );
});

test("reading the opportunity again clears the deleted-in-GHL marker", () => {
  const { snapshot } = build({
    existingSnapshot: { missingOpportunityId: "opp1", arrivalTime: "9:00" },
  });
  assert.equal("missingOpportunityId" in snapshot, false);
  assert.equal(snapshot.arrivalTime, "9:00");
});

test("only GHL's own not-found answer means the opportunity was deleted", () => {
  const body = '{"statusCode":404,"message":"Opportunity not found","code":"OPPORTUNITY_NOT_FOUND"}';
  assert.equal(isMissingOpportunityResponse(404, body), true);
  assert.equal(isMissingOpportunityResponse(404, "Cannot PUT /opportunities"), false);
  assert.equal(isMissingOpportunityResponse(500, body), false);
});
