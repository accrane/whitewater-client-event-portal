import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIntegrationError, vendorStatus } from "../../src/lib/observability/integration-error.ts";

test("the vendor's HTTP status is read from our error text", () => {
  assert.equal(vendorStatus({ error: 'GHL responded 404: {"statusCode":404}' }), "404");
  assert.equal(vendorStatus({ error: 'PandaDoc refused this action (403): {"info_message":"x"}' }), "403");
});

test("numbers from anywhere else are not taken for a status", () => {
  assert.equal(vendorStatus({ error: 'Could not reach GHL: {"note":"(404) 555-0100"}' }), null);
  assert.equal(vendorStatus({ error: "Room 404 is taken" }), null);
  assert.equal(vendorStatus({ contract_id: "403" }), null);
  assert.equal(vendorStatus({}), null);
  assert.equal(vendorStatus(null), null);
});

test("the error is named after the event type, so Sentry titles it that way", () => {
  const error = buildIntegrationError("contract_create", "Failed creating the PandaDoc contract.");
  assert.equal(String(error), "contract_create: Failed creating the PandaDoc contract.");
  assert.ok(error instanceof Error);
});
