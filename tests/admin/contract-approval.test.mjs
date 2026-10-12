import assert from "node:assert/strict";
import test from "node:test";

import { readApprovalRejection } from "../../src/lib/contracts/shared.ts";

const user = { email: "dmaddox@whitewater.org", first_name: "Danielle", last_name: "Maddox", id: "u1" };

test("a rejected step yields the approver and their note", () => {
  const execution = {
    steps: [
      { id: "s1", reject_user: user, reject_message: "Use the buffet price.", approve_user: null },
    ],
  };
  assert.deepEqual(readApprovalRejection(execution), {
    byName: "Danielle Maddox",
    byEmail: "dmaddox@whitewater.org",
    message: "Use the buffet price.",
  });
});

test("a blank note is null; a missing name falls back to nothing", () => {
  const execution = {
    steps: [
      { reject_user: { email: "x@whitewater.org", first_name: "", last_name: null }, reject_message: "" },
    ],
  };
  assert.deepEqual(readApprovalRejection(execution), {
    byName: null,
    byEmail: "x@whitewater.org",
    message: null,
  });
});

test("no rejection when the step was approved, pending, or the payload is odd", () => {
  assert.equal(readApprovalRejection(null), null);
  assert.equal(readApprovalRejection("nope"), null);
  assert.equal(readApprovalRejection({ steps: "x" }), null);
  assert.equal(
    readApprovalRejection({ steps: [{ approve_user: user, approve_message: "", reject_user: null, reject_message: null }] }),
    null,
  );
  assert.equal(readApprovalRejection({ steps: [{ reject_user: null, reject_message: null }] }), null);
});
