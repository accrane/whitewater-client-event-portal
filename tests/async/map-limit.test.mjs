import assert from "node:assert/strict";
import test from "node:test";

import { mapWithConcurrency } from "../../src/lib/async/map-limit.ts";

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

test("mapWithConcurrency never runs more than the limit at once", async () => {
  let running = 0;
  let peak = 0;
  const outcome = await mapWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    running += 1;
    peak = Math.max(peak, running);
    await tick();
    running -= 1;
    return n * 2;
  });
  assert.equal(peak, 3);
  assert.deepEqual(
    outcome.results.map((result) => result && result.ok && result.value),
    [2, 4, 6, 8, 10, 12, 14],
  );
  assert.equal(outcome.skipped, 0);
});

test("mapWithConcurrency records failures without stopping", async () => {
  const outcome = await mapWithConcurrency(["a", "b", "c"], 2, async (item) => {
    if (item === "b") throw new Error("boom");
    return item;
  });
  assert.equal(outcome.results[0].ok, true);
  assert.equal(outcome.results[1].ok, false);
  assert.equal(outcome.results[1].error.message, "boom");
  assert.equal(outcome.results[2].ok, true);
});

test("mapWithConcurrency starts nothing new after the deadline", async () => {
  let clock = 0;
  const outcome = await mapWithConcurrency(
    [1, 2, 3, 4, 5],
    2,
    async () => {
      clock += 10;
    },
    { deadlineMs: 25, now: () => clock },
  );
  // Two start at 0, the clock reaches 20; one more starts (20 < 25) and
  // takes it to 30; nothing else starts.
  assert.equal(outcome.started, 3);
  assert.equal(outcome.skipped, 2);
  assert.equal(outcome.results[3], null);
  assert.equal(outcome.results[4], null);
});

test("mapWithConcurrency handles an empty list", async () => {
  const outcome = await mapWithConcurrency([], 4, async () => 1);
  assert.deepEqual(outcome, { results: [], started: 0, skipped: 0 });
});
