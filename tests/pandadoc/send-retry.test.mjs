import assert from "node:assert/strict";
import test from "node:test";

import { SEND_RETRY_WAITS_MS, sendWhenReady } from "../../src/lib/pandadoc/send-retry.ts";

const notReady = {
  ok: false,
  status: 409,
  error:
    'PandaDoc responded 409: {"info_message":"The document isn\'t ready for a status transition yet. If you receive this error, please consider implementing a retry for this operation."}',
};

async function run(results) {
  const waits = [];
  let calls = 0;
  const result = await sendWhenReady(
    async () => results[Math.min(calls++, results.length - 1)],
    async (ms) => waits.push(ms),
  );
  return { result, calls, waits };
}

test("a document that isn't ready is sent again until it goes through", async () => {
  const sent = { ok: true, data: undefined };
  assert.deepEqual(await run([notReady, notReady, sent]), {
    result: sent,
    calls: 3,
    waits: SEND_RETRY_WAITS_MS.slice(0, 2),
  });
});

test("a successful send is never repeated", async () => {
  assert.equal((await run([{ ok: true, data: undefined }])).calls, 1);
});

test("it gives up after the last wait and returns PandaDoc's answer", async () => {
  const { result, calls } = await run([notReady]);
  assert.equal(result, notReady);
  assert.equal(calls, SEND_RETRY_WAITS_MS.length + 1);
});

test("other failures are not retried: the send may have gone through", async () => {
  for (const failure of [
    { ok: false, status: 409, error: "PandaDoc responded 409: already sent" },
    { ok: false, status: 403, error: "PandaDoc refused this action (403): not allowed" },
    { ok: false, error: "PandaDoc did not respond within 20s" },
  ]) {
    assert.equal((await run([failure])).calls, 1);
  }
});
