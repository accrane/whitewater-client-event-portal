import assert from "node:assert/strict";
import test from "node:test";

import {
  finalPaymentLinksFor,
  isFinalPaymentTemplate,
} from "../../src/lib/contracts/final-payment-link.ts";

const FINAL = new Set(["final"]);
const doc = (over = {}) => ({
  templateId: "final",
  status: "completed",
  pandadocStatus: "document.waiting_pay",
  paidByCheck: false,
  createdAt: "2026-12-01",
  sharedLink: "PAY",
  ...over,
});
const none = { balance: null, invoice: null };

test("Final Payment templates are recognised by name", () => {
  assert.ok(isFinalPaymentTemplate("Final Payment"));
  assert.ok(isFinalPaymentTemplate("Whitewater Santee Final Payment"));
  assert.ok(!isFinalPaymentTemplate("Group w/ Catering"));
});

test("the original contract never stands in for the final payment", () => {
  assert.deepEqual(finalPaymentLinksFor([doc({ templateId: "group" }), doc({ templateId: null })], FINAL), none);
});

test("an open final payment gives both links, and the newest wins", () => {
  assert.deepEqual(
    finalPaymentLinksFor([doc({ sharedLink: "OLD", createdAt: "2026-11-01" }), doc()], FINAL),
    { balance: "PAY", invoice: "PAY" },
  );
});

test("a paid final payment is an invoice, not a balance to pay", () => {
  const paid = { balance: null, invoice: "PAY" };
  assert.deepEqual(finalPaymentLinksFor([doc({ pandadocStatus: "document.paid" })], FINAL), paid);
  assert.deepEqual(finalPaymentLinksFor([doc({ paidByCheck: true })], FINAL), paid);
});

test("unsent, draft and voided documents don't count", () => {
  for (const over of [{ sharedLink: null }, { status: "draft" }, { status: "voided" }]) {
    assert.deepEqual(finalPaymentLinksFor([doc(over)], FINAL), none);
  }
});
