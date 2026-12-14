import assert from "node:assert/strict";
import test from "node:test";

import { parseDnd } from "../../src/lib/ghl/contact-dnd.ts";

test("a contact with no DND fields can be reached on every channel", () => {
  assert.deepEqual(parseDnd({}), { all: false, sms: false, email: false });
});

test("a STOP text (SMS status permanent) blocks SMS only", () => {
  const dnd = parseDnd({
    dnd: false,
    dndSettings: {
      SMS: { status: "permanent", message: "STOP_KEYWORD" },
      RCS: { status: "permanent", message: "STOP_KEYWORD" },
    },
  });
  assert.deepEqual(dnd, { all: false, sms: true, email: false });
});

test("DND switched on in GHL (status active) blocks that channel", () => {
  const dnd = parseDnd({ dndSettings: { Email: { status: "active" } } });
  assert.deepEqual(dnd, { all: false, sms: false, email: true });
});

test("an inactive status leaves the channel open", () => {
  const dnd = parseDnd({ dndSettings: { SMS: { status: "inactive" } } });
  assert.equal(dnd.sms, false);
});

test("contact-level DND blocks every channel", () => {
  assert.deepEqual(parseDnd({ dnd: true }), { all: true, sms: true, email: true });
});
