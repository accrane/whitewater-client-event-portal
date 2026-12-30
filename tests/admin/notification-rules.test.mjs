import assert from "node:assert/strict";
import test from "node:test";

import {
  buildNotifications,
  profileInitials,
} from "../../src/lib/admin/notification-rules.ts";

const NONE = { coordinatorName: null, coordinatorEmail: null, coordinatorGhlUserId: null };
const SAM = { ...NONE, coordinatorEmail: "sam@example.com" };
const PAT = { ...NONE, coordinatorEmail: "pat@example.com" };

const event = (over = {}) => ({
  id: "e1",
  name: "Acme Retreat",
  contactName: "Kim Client",
  opportunityId: "o1",
  active: true,
  createdAt: "2026-12-01T00:00:00Z",
  ...SAM,
  ...over,
});
const contract = (over = {}) => ({
  id: "c1",
  name: "Event Contract",
  status: "approval",
  createdBy: "sam@example.com",
  sentAt: "2026-12-10T00:00:00Z",
  updatedAt: "2026-12-30T00:00:00Z",
  rejectedAt: null,
  rejectedBy: null,
  approvedAt: null,
  event: event(),
  ...over,
});
const viewer = (email, manager = false) => ({
  email,
  manager,
  owns: (owner) => owner.coordinatorEmail === email,
});
const sam = viewer("sam@example.com");
const pat = viewer("pat@example.com");
const manager = viewer("boss@example.com", true);
const build = (input, who) =>
  buildNotifications({ replies: [], contracts: [], reviews: [], ...input }, who);

test("a reply goes to the event's coordinator and opens the conversation", () => {
  const replies = [
    { contactId: "k1", at: "2026-12-28T00:00:00Z", events: [event()], opportunity: null },
  ];
  const [item] = build({ replies }, sam);
  assert.equal(item.title, "Kim Client replied");
  assert.equal(item.href, null);
  assert.deepEqual(item.conversation, {
    contactId: "k1",
    contactName: "Kim Client",
    eventId: "e1",
    opportunityId: "o1",
  });
  assert.equal(build({ replies }, pat).length, 0);
  assert.equal(build({ replies }, manager).length, 0);
});

test("a contact with several events opens on the viewer's own, else the newest", () => {
  const replies = [
    {
      contactId: "k1",
      at: "2026-12-28T00:00:00Z",
      opportunity: null,
      events: [
        event(),
        event({ id: "e2", createdAt: "2026-12-20T00:00:00Z" }),
        event({ id: "e3", createdAt: "2026-12-25T00:00:00Z", ...PAT }),
      ],
    },
  ];
  assert.equal(build({ replies }, sam)[0].conversation.eventId, "e2");
  assert.equal(build({ replies }, pat)[0].conversation.eventId, "e3");
});

test("replies nobody is assigned to reach managers only", () => {
  const unassigned = { contactId: "k1", at: "2026-12-28T00:00:00Z", events: [event(NONE)], opportunity: null };
  const orphan = { contactId: "k2", at: "2026-12-27T00:00:00Z", events: [], opportunity: null };
  assert.equal(build({ replies: [unassigned, orphan] }, manager).length, 2);
  assert.equal(build({ replies: [unassigned, orphan] }, sam).length, 0);
});

test("before there is an event, the opportunity's owner gets the reply", () => {
  const replies = [
    {
      contactId: "k1",
      at: "2026-12-28T00:00:00Z",
      events: [],
      opportunity: { id: "o9", contactName: "New Lead", ...SAM },
    },
  ];
  assert.equal(build({ replies }, sam)[0].conversation.opportunityId, "o9");
  assert.equal(build({ replies }, manager).length, 0);
});

test("approvals are for managers, outcomes for the coordinator or creator", () => {
  assert.equal(build({ contracts: [contract()] }, manager)[0].kind, "approval");
  assert.equal(build({ contracts: [contract()] }, sam).length, 0);
  assert.equal(build({ contracts: [contract()] }, manager)[0].detail, "Acme Retreat · Event Contract");
  const named = contract({ name: "03-05-2027 - Acme Retreat" });
  assert.equal(build({ contracts: [named] }, manager)[0].detail, "03-05-2027 - Acme Retreat");

  const rejected = contract({ status: "rejected", rejectedAt: "2026-12-11T00:00:00Z", rejectedBy: "Dana" });
  assert.equal(build({ contracts: [rejected] }, sam)[0].title, "Contract rejected by Dana");
  assert.equal(build({ contracts: [rejected] }, manager).length, 0);

  const approved = contract({
    status: "sent",
    approvedAt: "2026-12-12T00:00:00Z",
    createdBy: "Pat@Example.com",
  });
  assert.equal(build({ contracts: [approved] }, sam)[0].clearsOnOpen, true);
  assert.equal(build({ contracts: [approved] }, pat).length, 1);
  // Edited and back in approval: the old approval is no longer news.
  assert.equal(build({ contracts: [{ ...approved, status: "approval" }] }, sam).length, 0);
});

test("client submissions group per event, and drop once the event is over", () => {
  const reviews = [
    { type: "vendor", at: "2026-12-01T00:00:00Z", event: event() },
    { type: "vendor", at: "2026-12-03T00:00:00Z", event: event() },
    { type: "checklist", at: "2026-12-02T00:00:00Z", event: event() },
    { type: "upload", at: "2026-12-04T00:00:00Z", event: event({ id: "e2", active: false }) },
  ];
  const items = build({ reviews }, sam);
  assert.deepEqual(
    items.map((item) => [item.title, item.at, item.href]),
    [
      ["2 vendors to review", "2026-12-03T00:00:00Z", "/admin/events/e1#vendors"],
      ["Checklist section to review", "2026-12-02T00:00:00Z", "/admin/events/e1/checklist"],
    ],
  );
});

test("profile initials come from the name, else the email", () => {
  assert.equal(profileInitials("Danielle Maddox", "dmaddox@example.com"), "DM");
  assert.equal(profileInitials("Mary Ann Smith", null), "MS");
  assert.equal(profileInitials(null, "sam.rivers@example.com"), "SR");
  assert.equal(profileInitials("", "austin@example.com"), "A");
  assert.equal(profileInitials(null, null), "?");
});
