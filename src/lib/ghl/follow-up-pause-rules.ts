// Which paused contacts can have their pause lifted, decided from one sweep
// of the pipeline's open opportunities instead of one GHL call per pause.
// Import-free so the tests can run it.

export type PauseResumeReason = "booked" | "lost" | "won";

export type PlannedPause<P> = { pause: P; reason: PauseResumeReason };

// `open` is every open opportunity GHL returned (id → stage). When the
// sweep was complete, a paused opportunity missing from it is no longer open
// (won, lost, abandoned, deleted, or moved to another pipeline) and needs a
// single look-up to say which; when the sweep was cut short or failed,
// nothing can be concluded from absence, so those are left for next time.
export function planPauseReconcile<
  P extends { ghlOpportunityId: string | null },
>(
  pauses: readonly P[],
  open: ReadonlyMap<string, { pipelineStageId: string | null }>,
  options: {
    sweepComplete: boolean;
    bookedStageId: string | null;
    lostStageId: string | null;
  },
): { resume: PlannedPause<P>[]; lookUp: P[] } {
  const resume: PlannedPause<P>[] = [];
  const lookUp: P[] = [];
  for (const pause of pauses) {
    const opportunityId = pause.ghlOpportunityId;
    if (!opportunityId) continue;
    const found = open.get(opportunityId);
    if (found) {
      const reason = stageResumeReason(found.pipelineStageId, options);
      if (reason) resume.push({ pause, reason });
    } else if (options.sweepComplete) {
      lookUp.push(pause);
    }
  }
  return { resume, lookUp };
}

// An opportunity's own status and stage, as one look-up returns them.
export function opportunityResumeReason(
  opportunity: { status: string | null; pipelineStageId: string | null },
  stages: { bookedStageId: string | null; lostStageId: string | null },
): PauseResumeReason | null {
  const status = (opportunity.status ?? "").toLowerCase();
  if (status === "won") return "won";
  if (status === "lost" || status === "abandoned") return "lost";
  return stageResumeReason(opportunity.pipelineStageId, stages);
}

function stageResumeReason(
  stageId: string | null,
  { bookedStageId, lostStageId }: { bookedStageId: string | null; lostStageId: string | null },
): PauseResumeReason | null {
  if (stageId && bookedStageId && stageId === bookedStageId) return "booked";
  if (stageId && lostStageId && stageId === lostStageId) return "lost";
  return null;
}
