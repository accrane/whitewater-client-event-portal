import assert from "node:assert/strict";
import test from "node:test";

import {
  EVENT_REFRESH_MIN_AGE_MS,
  rowsFingerprint,
  syncedRecently,
} from "../../src/lib/admin/event-refresh-rules.ts";

test("syncedRecently: within the window only", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  assert.equal(syncedRecently("2026-12-18T11:59:00Z", now), true);
  assert.equal(syncedRecently("2026-12-18T11:57:59Z", now), false);
  assert.equal(syncedRecently(null, now), false);
  assert.equal(syncedRecently("not a date", now), false);
  assert.equal(syncedRecently("2026-12-18T11:59:59Z", now, 500), false);
  // A timestamp far in the future (bad clock) doesn't count forever.
  assert.equal(syncedRecently("2027-01-01T00:00:00Z", now), false);
  assert.equal(EVENT_REFRESH_MIN_AGE_MS, 120_000);
});

test("rowsFingerprint ignores key order and sync bookkeeping", () => {
  const before = [
    { id: "e1", ghl_snapshot: { b: 1, a: 2 }, updated_at: "x", last_synced_at: "1" },
    { id: "c1", status: "sent", updated_at: "y" },
  ];
  const after = [
    { last_synced_at: "2", updated_at: "z", ghl_snapshot: { a: 2, b: 1 }, id: "e1" },
    { id: "c1", status: "sent", updated_at: "w" },
  ];
  assert.equal(rowsFingerprint(before), rowsFingerprint(after));
});

test("rowsFingerprint notices a real change, even nested", () => {
  const base = [{ id: "e1", ghl_snapshot: { eventDate: "2026-05-01", updated_at: "a" } }];
  const moved = [{ id: "e1", ghl_snapshot: { eventDate: "2026-05-02", updated_at: "a" } }];
  const nestedVolatile = [{ id: "e1", ghl_snapshot: { eventDate: "2026-05-01", updated_at: "b" } }];
  assert.notEqual(rowsFingerprint(base), rowsFingerprint(moved));
  // Only top-level bookkeeping columns are ignored.
  assert.notEqual(rowsFingerprint(base), rowsFingerprint(nestedVolatile));
  assert.notEqual(
    rowsFingerprint([{ id: "c1", status: "sent" }]),
    rowsFingerprint([{ id: "c1", status: "viewed" }]),
  );
});
