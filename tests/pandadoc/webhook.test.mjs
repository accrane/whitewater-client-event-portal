import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import {
  pandaDocSignatureMatches,
  webhookDocumentIds,
  webhookResponseStatus,
} from "../../src/lib/pandadoc/webhook.ts";

const KEY = "test-shared-key";
const BODY = JSON.stringify([
  { event: "document_state_changed", data: { id: "doc1", status: "document.completed" } },
]);
const sign = (body, key = KEY) => createHmac("sha256", key).update(body).digest("hex");

test("a delivery signed with the shared key is accepted", () => {
  assert.equal(pandaDocSignatureMatches(BODY, sign(BODY), KEY), true);
});

test("the signature is read without case and surrounding space", () => {
  assert.equal(pandaDocSignatureMatches(BODY, ` ${sign(BODY).toUpperCase()} `, KEY), true);
});

test("a changed body, another key, or a truncated signature is refused", () => {
  assert.equal(pandaDocSignatureMatches(`${BODY} `, sign(BODY), KEY), false);
  assert.equal(pandaDocSignatureMatches(BODY, sign(BODY, "other-key"), KEY), false);
  assert.equal(pandaDocSignatureMatches(BODY, sign(BODY).slice(0, 63), KEY), false);
});

test("no key configured, or no signature sent, never matches", () => {
  assert.equal(pandaDocSignatureMatches(BODY, sign(BODY, ""), ""), false);
  assert.equal(pandaDocSignatureMatches(BODY, sign(BODY), undefined), false);
  assert.equal(pandaDocSignatureMatches(BODY, null, KEY), false);
  assert.equal(pandaDocSignatureMatches(BODY, "", KEY), false);
});

test("a signature of the right length with non-hex characters is refused, not a crash", () => {
  // 64 UTF-16 units but more than 64 bytes: comparing byte buffers of
  // different lengths would throw.
  const forged = "é".repeat(64);
  assert.equal(pandaDocSignatureMatches(BODY, forged, KEY), false);
});

test("document ids are read from every event, once each", () => {
  assert.deepEqual(
    webhookDocumentIds([
      { event: "document_state_changed", data: { id: "doc1" } },
      { event: "recipient_completed", data: { id: "doc1" } },
      { event: "document_state_changed", data: { id: "doc2" } },
    ]),
    ["doc1", "doc2"],
  );
});

test("a single event object is accepted too", () => {
  assert.deepEqual(webhookDocumentIds({ data: { id: "doc9" } }), ["doc9"]);
});

test("events without a usable id are skipped", () => {
  assert.deepEqual(
    webhookDocumentIds([null, 7, "x", {}, { data: null }, { data: { id: "" } }, { data: { id: 42 } }]),
    [],
  );
  assert.deepEqual(webhookDocumentIds(null), []);
});

test("any failed document answers 500 so PandaDoc delivers again", () => {
  assert.equal(webhookResponseStatus({}), 200);
  assert.equal(webhookResponseStatus({ doc1: "completed", doc2: "not_tracked" }), 200);
  assert.equal(webhookResponseStatus({ doc1: "completed", doc2: "error" }), 500);
});
