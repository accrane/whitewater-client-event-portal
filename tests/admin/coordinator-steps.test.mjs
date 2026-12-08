import assert from "node:assert/strict";
import test from "node:test";

import {
  buildCoordinatorSteps,
  canMarkStep,
  isPostEventSnippet,
  isThreeWeekSnippet,
  isWelcomeSnippet,
} from "../../src/lib/admin/coordinator-steps.ts";

const NOW = Date.parse("2026-11-01T15:00:00.000Z");
const HOUR = 60 * 60 * 1000;

function input(overrides = {}) {
  return {
    today: "2026-11-01",
    now: NOW,
    createdAt: new Date(NOW - 2 * HOUR).toISOString(),
    eventDate: "2026-12-12",
    eventEndDate: null,
    expedited: false,
    inquirySource: "form",
    salesforce: null,
    coordinatorName: null,
    stageName: "New Inquiry",
    opportunityStatus: "open",
    staffWroteByHand: false,
    snippetsSent: [],
    numberOfGuests: null,
    arrivalTime: null,
    meetingLocation: null,
    roomCount: 0,
    contracts: [],
    launched: false,
    checklistSectionCount: 0,
    scheduleItemCount: 0,
    hasFacilitator: false,
    reviewWaiting: 0,
    marks: {},
    ...overrides,
  };
}

const contract = (status, extra = {}) => ({
  status,
  pandadocStatus: null,
  payByCheckAt: null,
  ...extra,
});

function step(result, key) {
  return result.groups.flatMap((group) => group.steps).find((s) => s.key === key);
}

test("a new inquiry has nothing done and starts with assigning a coordinator", () => {
  const result = buildCoordinatorSteps(input());
  assert.equal(result.done, 0);
  // The automatic reminders are shown but never counted.
  assert.equal(result.total, 16);
  assert.equal(result.next.key, "coordinator_assigned");
  assert.equal(step(result, "reminders_automatic").status, "automatic");
});

test("only the first open step is next", () => {
  const result = buildCoordinatorSteps(input({ coordinatorName: "Dana Lee" }));
  assert.equal(step(result, "coordinator_assigned").status, "done");
  assert.equal(step(result, "coordinator_assigned").doneBy, "auto");
  assert.equal(result.next.key, "welcome_sent");
  assert.equal(step(result, "room_held").status, "todo");
});

test("the welcome is done by a hand-written message, an EC Welcome snippet, or the deal moving on", () => {
  const done = (overrides) =>
    step(buildCoordinatorSteps(input(overrides)), "welcome_sent").status === "done";
  assert.equal(done({}), false);
  assert.equal(done({ staffWroteByHand: true }), true);
  assert.equal(done({ snippetsSent: ["EC Welcome - Day Pass"] }), true);
  assert.equal(done({ stageName: "Planning" }), true);
  assert.equal(done({ stageName: "Lost" }), false);
});

test("an unanswered website inquiry is overdue after a day; a phone inquiry is not", () => {
  const old = { createdAt: new Date(NOW - 50 * HOUR).toISOString() };
  assert.equal(step(buildCoordinatorSteps(input(old)), "welcome_sent").overdueDays, 2);
  assert.equal(
    step(buildCoordinatorSteps(input({ ...old, inquirySource: "phone" })), "welcome_sent")
      .overdueDays,
    null,
  );
  assert.equal(step(buildCoordinatorSteps(input()), "welcome_sent").overdueDays, null);
});

test("event details list what is still missing", () => {
  const result = buildCoordinatorSteps(input({ numberOfGuests: 45, arrivalTime: "9:00 AM" }));
  assert.equal(step(result, "details_filled").status, "todo");
  assert.match(step(result, "details_filled").detail, /meeting location/);
  assert.doesNotMatch(step(result, "details_filled").detail, /guest count/);
});

test("the proposal steps follow the contract through PandaDoc", () => {
  const at = (contracts, extra = {}) => {
    const result = buildCoordinatorSteps(input({ contracts, ...extra }));
    return [
      "proposal_created",
      "proposal_approved",
      "proposal_sent",
      "contract_signed",
      "first_payment",
    ].map((key) => step(result, key).status === "done");
  };
  assert.deepEqual(at([contract("draft")]), [false, false, false, false, false]);
  assert.deepEqual(at([contract("approval")]), [true, false, false, false, false]);
  assert.deepEqual(at([contract("sent")]), [true, true, false, false, false]);
  assert.deepEqual(at([contract("sent")], { stageName: "Proposal Sent" }), [
    true, true, true, false, false,
  ]);
  assert.deepEqual(at([contract("sent")], { snippetsSent: ["Proposal Email"] }), [
    true, true, true, false, false,
  ]);
  assert.deepEqual(at([contract("completed")]), [true, true, true, true, false]);
  assert.deepEqual(
    at([contract("completed", { pandadocStatus: "document.paid" })]),
    [true, true, true, true, true],
  );
  assert.deepEqual(
    at([contract("completed", { payByCheckAt: "2026-11-01T00:00:00Z" })]),
    [true, true, true, true, true],
  );
  assert.deepEqual(at([contract("voided")]), [false, false, false, false, false]);
});

test("a rejected proposal says so on the approval step", () => {
  const result = buildCoordinatorSteps(input({ contracts: [contract("rejected")] }));
  assert.equal(step(result, "proposal_created").status, "done");
  assert.match(step(result, "proposal_approved").detail, /rejected/);
});

test("contract deadlines match the dashboard: 21 and 14 days, 3 and 1 when expedited", () => {
  const normal = buildCoordinatorSteps(input());
  assert.equal(step(normal, "contract_signed").due, "2026-11-21");
  assert.equal(step(normal, "first_payment").due, "2026-11-28");
  const fast = buildCoordinatorSteps(input({ expedited: true }));
  assert.equal(step(fast, "contract_signed").due, "2026-12-09");
  assert.equal(step(fast, "first_payment").due, "2026-12-11");
  assert.equal(step(fast, "reminder_3_weeks").due, null);
});

test("a step is overdue once its due day has passed, and only while open", () => {
  const late = buildCoordinatorSteps(input({ today: "2026-11-24" }));
  assert.equal(step(late, "contract_signed").overdueDays, 3);
  assert.equal(step(late, "reminder_3_weeks").overdueDays, 3);
  const onTheDay = buildCoordinatorSteps(input({ today: "2026-11-21" }));
  assert.equal(step(onTheDay, "contract_signed").overdueDays, null);
  const signed = buildCoordinatorSteps(
    input({ today: "2026-11-24", contracts: [contract("completed")] }),
  );
  assert.equal(step(signed, "contract_signed").overdueDays, null);
});

test("the post-event follow-up is due the day after the last day", () => {
  assert.equal(step(buildCoordinatorSteps(input()), "post_event").due, "2026-12-13");
  assert.equal(
    step(buildCoordinatorSteps(input({ eventEndDate: "2026-12-14" })), "post_event").due,
    "2026-12-15",
  );
  assert.equal(
    step(buildCoordinatorSteps(input({ eventDate: null })), "post_event").due,
    null,
  );
});

test("reminder snippets tick their steps", () => {
  const result = buildCoordinatorSteps(
    input({
      snippetsSent: ["3 Weeks Before - Day Pass Text ", "Post-Event Feedback & Balance "],
    }),
  );
  assert.equal(step(result, "reminder_3_weeks").status, "done");
  assert.equal(step(result, "post_event").status, "done");
  assert.equal(isThreeWeekSnippet("Proposal Email"), false);
  assert.equal(isPostEventSnippet("EC Welcome Text"), false);
  assert.equal(isWelcomeSnippet("EC Welcome - General Venue "), true);
});

test("a manual tick finishes a step and keeps who ticked it", () => {
  const mark = { status: "done", markedBy: "dana@example.org", markedAt: "2026-11-01T12:00:00Z" };
  const result = buildCoordinatorSteps(input({ marks: { coordinator_assigned: mark } }));
  const assigned = step(result, "coordinator_assigned");
  assert.equal(assigned.status, "done");
  assert.equal(assigned.doneBy, "manual");
  assert.deepEqual(assigned.mark, mark);
  assert.equal(result.next.key, "welcome_sent");
  assert.equal(result.done, 1);
});

test("a step the data already finished stays automatic even with a tick", () => {
  const mark = { status: "done", markedBy: "dana@example.org", markedAt: "2026-11-01T12:00:00Z" };
  const result = buildCoordinatorSteps(
    input({ coordinatorName: "Dana Lee", marks: { coordinator_assigned: mark } }),
  );
  assert.equal(step(result, "coordinator_assigned").doneBy, "auto");
});

test("N/A only applies to the facilitator", () => {
  const na = { status: "na", markedBy: null, markedAt: "2026-11-01T12:00:00Z" };
  const result = buildCoordinatorSteps(input({ marks: { facilitator: na, room_held: na } }));
  assert.equal(step(result, "facilitator").status, "na");
  // Elsewhere an N/A mark just counts as ticked.
  assert.equal(step(result, "room_held").status, "done");
  assert.equal(result.done, 2);
});

test("client submissions: done once launched with nothing waiting, and not tickable", () => {
  const status = (overrides) =>
    step(buildCoordinatorSteps(input(overrides)), "submissions_reviewed").status;
  assert.notEqual(status({}), "done");
  assert.equal(status({ launched: true }), "done");
  assert.notEqual(status({ launched: true, reviewWaiting: 2 }), "done");
  const mark = { status: "done", markedBy: null, markedAt: "2026-11-01T12:00:00Z" };
  assert.notEqual(
    status({ launched: true, reviewWaiting: 2, marks: { submissions_reviewed: mark } }),
    "done",
  );
  assert.equal(canMarkStep("submissions_reviewed"), false);
  assert.equal(canMarkStep("reminders_automatic"), false);
  assert.equal(canMarkStep("welcome_sent"), true);
});

test("a finished event has no next step", () => {
  const result = buildCoordinatorSteps(
    input({
      today: "2026-12-20",
      coordinatorName: "Dana Lee",
      stageName: "Booked",
      opportunityStatus: "won",
      snippetsSent: ["3 Weeks Before - Generic Group", "Post-Event Feedback (No Payment)"],
      numberOfGuests: 45,
      arrivalTime: "9:00 AM",
      meetingLocation: "Pavilion B",
      roomCount: 1,
      contracts: [contract("completed", { pandadocStatus: "document.paid" })],
      launched: true,
      checklistSectionCount: 4,
      scheduleItemCount: 6,
      hasFacilitator: true,
    }),
  );
  assert.equal(result.next, null);
  assert.equal(result.done, result.total);
});

test("a Salesforce event starts past the proposal; signing and payment follow its documents", () => {
  const sf = (salesforce) =>
    buildCoordinatorSteps(
      input({ inquirySource: "salesforce", salesforce, stageName: null, opportunityStatus: null }),
    );
  const paid = sf({ signed: true, paid: true });
  for (const key of ["welcome_sent", "proposal_created", "proposal_approved", "proposal_sent", "contract_signed", "first_payment"]) {
    assert.equal(step(paid, key).status, "done", key);
  }
  assert.match(step(paid, "first_payment").detail, /remaining balance/);
  // The work still to do stays open: rooms, details, launch, checklist.
  assert.equal(step(paid, "room_held").status === "done", false);
  assert.equal(step(paid, "portal_launched").status === "done", false);

  const unpaid = sf({ signed: true, paid: false });
  assert.equal(step(unpaid, "contract_signed").status, "done");
  assert.notEqual(step(unpaid, "first_payment").status, "done");

  const unsigned = sf({ signed: false, paid: false });
  assert.notEqual(step(unsigned, "contract_signed").status, "done");
  assert.equal(step(unsigned, "welcome_sent").detail, "Done in Salesforce, before the event moved to the portal.");
});
