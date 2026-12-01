import assert from "node:assert/strict";
import test from "node:test";

import { formatEmailFrom } from "../../src/lib/ghl/email-from.ts";

test("the From is the sender's name and address", () => {
  assert.equal(
    formatEmailFrom({ name: "Dana Sender", email: "dana@example.org" }),
    "Dana Sender <dana@example.org>",
  );
});

test("no name, or a name that is just the address, gives the bare address", () => {
  assert.equal(formatEmailFrom({ name: null, email: "dana@example.org" }), "dana@example.org");
  assert.equal(formatEmailFrom({ name: "  ", email: " dana@example.org " }), "dana@example.org");
  assert.equal(
    formatEmailFrom({ name: "dana@example.org", email: "dana@example.org" }),
    "dana@example.org",
  );
});

test("characters that would break the header are taken out of the name", () => {
  assert.equal(
    formatEmailFrom({ name: 'Dana "D"\r\n<Sender>', email: "dana@example.org" }),
    "Dana D Sender <dana@example.org>",
  );
});

test("no valid address means no From, so GHL uses its default", () => {
  assert.equal(formatEmailFrom(null), null);
  assert.equal(formatEmailFrom({ name: "Dana", email: null }), null);
  assert.equal(formatEmailFrom({ name: "Dana", email: "not-an-address" }), null);
  assert.equal(formatEmailFrom({ name: "Dana", email: "a@b.org\nBcc: x@y.org" }), null);
});
