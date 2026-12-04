import assert from "node:assert/strict";
import test from "node:test";

import {
  contactEditChanges,
  describeContactUpdateError,
  normalizeContactEdit,
} from "../../src/lib/ghl/contact-edit.ts";

test("trims, lowercases the email, and keeps what was typed", () => {
  const result = normalizeContactEdit({
    firstName: " Jenny ",
    lastName: "Smith",
    email: " Jenny@Example.COM ",
    phone: "704-555-0100",
  });
  assert.deepEqual(result, {
    ok: true,
    value: { firstName: "Jenny", lastName: "Smith", email: "jenny@example.com", phone: "704-555-0100" },
  });
});

test("turns down a bad email, a short phone, no name, or neither email nor phone", () => {
  assert.equal(normalizeContactEdit({ firstName: "A", email: "jenny@example" }).ok, false);
  assert.equal(normalizeContactEdit({ firstName: "A", phone: "12" }).ok, false);
  assert.equal(normalizeContactEdit({ email: "a@b.co" }).ok, false);
  assert.equal(normalizeContactEdit({ firstName: "A" }).ok, false);
  assert.equal(normalizeContactEdit({ firstName: "A", phone: "7045550100" }).ok, true);
});

test("a duplicate email names the other contact", () => {
  const body = JSON.stringify({
    statusCode: 400,
    message: "This location does not allow duplicated contacts.",
    meta: { contactName: "Jenny Smith", contactId: "abc", matchingField: "email" },
  });
  assert.equal(
    describeContactUpdateError(400, body),
    "Another GoHighLevel contact (Jenny Smith) already has this email address. Fix or merge that contact in GoHighLevel first.",
  );
  const phone = JSON.stringify({ message: "duplicated", meta: { matchingField: "phone" } });
  assert.match(describeContactUpdateError(400, phone), /already has this phone number/);
});

test("other errors keep GHL's message", () => {
  assert.equal(describeContactUpdateError(422, JSON.stringify({ message: "phone invalid" })), "GoHighLevel responded 422: phone invalid");
  assert.match(describeContactUpdateError(401, ""), /write permission/);
});

test("changes list only what differs, ignoring case", () => {
  const after = { firstName: "Jenny", lastName: "Smith", email: "jenny@example.com", phone: "" };
  assert.deepEqual(
    contactEditChanges({ firstName: "Jenny", lastName: "Smith", email: "Jenny@Exmaple.com", phone: null }, after),
    { email: { from: "Jenny@Exmaple.com", to: "jenny@example.com" } },
  );
  assert.deepEqual(contactEditChanges({ ...after, email: "JENNY@example.com" }, after), {});
});

test("an emptied email or phone isn't a change (it isn't sent)", () => {
  const after = { firstName: "Jenny", lastName: "Smith", email: "", phone: "7045550100" };
  assert.deepEqual(
    contactEditChanges({ firstName: "Jenny", lastName: "Smith", email: "jenny@example.com", phone: "7045550100" }, after),
    {},
  );
});
