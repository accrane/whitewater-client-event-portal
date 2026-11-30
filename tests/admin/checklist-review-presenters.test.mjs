import assert from "node:assert/strict";
import test from "node:test";

import { buildChecklistReviewCountsByEvent } from "../../src/lib/admin/checklist-review-presenters.ts";

test("buildChecklistReviewCountsByEvent groups ready-for-review sections by event", () => {
  const counts = buildChecklistReviewCountsByEvent([
    { event_id: "event-1", status: "ready_for_review" },
    { event_id: "event-1", status: "complete" },
    { event_id: "event-2", status: "ready_for_review" },
    { event_id: "event-2", status: "ready_for_review" },
    { event_id: "event-3", status: "open" },
  ]);

  assert.deepEqual(counts, new Map([
    ["event-1", 1],
    ["event-2", 2],
  ]));
});

test("buildChecklistReviewCountsByEvent leaves out events with nothing to review", () => {
  const counts = buildChecklistReviewCountsByEvent([
    { event_id: "event-1", status: "open" },
    { event_id: "event-1", status: "complete" },
  ]);

  assert.equal(counts.size, 0);
  assert.equal(counts.get("event-1") ?? 0, 0);
});
