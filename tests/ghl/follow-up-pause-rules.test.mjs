import assert from "node:assert/strict";
import test from "node:test";

import {
  opportunityResumeReason,
  planPauseReconcile,
} from "../../src/lib/ghl/follow-up-pause-rules.ts";

const stages = { bookedStageId: "stage-booked", lostStageId: "stage-lost" };
const pause = (id, opportunityId) => ({ id, ghlOpportunityId: opportunityId });

test("planPauseReconcile settles open deals from the sweep alone", () => {
  const open = new Map([
    ["opp-booked", { pipelineStageId: "stage-booked" }],
    ["opp-lost", { pipelineStageId: "stage-lost" }],
    ["opp-working", { pipelineStageId: "stage-contacted" }],
  ]);
  const pauses = [
    pause("p1", "opp-booked"),
    pause("p2", "opp-lost"),
    pause("p3", "opp-working"),
    pause("p4", "opp-closed"),
    pause("p5", null),
  ];
  const plan = planPauseReconcile(pauses, open, { ...stages, sweepComplete: true });
  assert.deepEqual(
    plan.resume.map((entry) => [entry.pause.id, entry.reason]),
    [
      ["p1", "booked"],
      ["p2", "lost"],
    ],
  );
  // No longer open: one look-up decides won or lost.
  assert.deepEqual(plan.lookUp.map((entry) => entry.id), ["p4"]);
});

test("planPauseReconcile concludes nothing from absence when the sweep was partial", () => {
  const plan = planPauseReconcile(
    [pause("p1", "opp-missing"), pause("p2", "opp-booked")],
    new Map([["opp-booked", { pipelineStageId: "stage-booked" }]]),
    { ...stages, sweepComplete: false },
  );
  assert.deepEqual(plan.lookUp, []);
  assert.deepEqual(plan.resume.map((entry) => entry.pause.id), ["p2"]);
});

test("planPauseReconcile with no Booked/Lost stage configured lifts nothing open", () => {
  const plan = planPauseReconcile(
    [pause("p1", "opp-1")],
    new Map([["opp-1", { pipelineStageId: "stage-booked" }]]),
    { bookedStageId: null, lostStageId: null, sweepComplete: true },
  );
  assert.deepEqual(plan, { resume: [], lookUp: [] });
});

test("opportunityResumeReason reads status first, then stage", () => {
  assert.equal(opportunityResumeReason({ status: "won", pipelineStageId: null }, stages), "won");
  assert.equal(opportunityResumeReason({ status: "LOST", pipelineStageId: null }, stages), "lost");
  assert.equal(
    opportunityResumeReason({ status: "abandoned", pipelineStageId: "stage-booked" }, stages),
    "lost",
  );
  assert.equal(
    opportunityResumeReason({ status: "open", pipelineStageId: "stage-booked" }, stages),
    "booked",
  );
  assert.equal(opportunityResumeReason({ status: "open", pipelineStageId: "x" }, stages), null);
  assert.equal(opportunityResumeReason({ status: null, pipelineStageId: null }, stages), null);
});
