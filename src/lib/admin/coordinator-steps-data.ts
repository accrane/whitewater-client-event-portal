import "server-only";

import { getEventChecklistSections } from "@/lib/admin/checklist-sections";
import { listEventContracts } from "@/lib/admin/contracts";
import { salesforceContractState } from "@/lib/salesforce/event-import";
import {
  buildCoordinatorSteps,
  canMarkStep,
  canMarkStepNotApplicable,
  isStepKey,
  type CoordinatorSteps,
  type StepKey,
  type StepMark,
  type StepMarkStatus,
} from "@/lib/admin/coordinator-steps";
import { getScheduleItems } from "@/lib/admin/event-schedule";
import {
  listEventUploads,
  listEventVendors,
  type AdminEventDetail,
} from "@/lib/admin/events";
import { listEventReservations } from "@/lib/admin/room-calendar";
import { isClientUploadNeedingReview } from "@/lib/admin/upload-review-presenters";
import { isClientSubmittedVendorNeedingReview } from "@/lib/admin/vendor-submission-presenters";
import { venueDay } from "@/lib/dates/event-dates";
import { readConversationActivity } from "@/lib/ghl/conversation-activity";
import { fetchOpportunity } from "@/lib/ghl/location-data";
import { fetchConfiguredPipeline } from "@/lib/ghl/opportunities";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

// Everything the Coordinator Steps tab shows for one event, read fresh on
// each load. Each source fails soft: a step whose source can't be read just
// stays open (and can still be ticked by hand).

// Log rows that carry the names of the snippets in a sent message.
const SNIPPET_LOG_EVENT_TYPES = [
  "conversation_message_send",
  "coordinator_intro_tag",
  "opportunity_move_to_proposal_sent",
];

export type StepReviewCounts = {
  vendors: number;
  uploads: number;
  facilitator: number;
  checklist: number;
};

export type CoordinatorStepsData = {
  steps: CoordinatorSteps;
  review: StepReviewCounts;
  // False when event_step_marks can't be read (migration not applied yet):
  // the tab hides the tick controls instead of failing on click.
  marksAvailable: boolean;
};

async function soft<T>(label: string, work: Promise<T>, fallback: T): Promise<T> {
  try {
    return await work;
  } catch (error) {
    console.error(`Coordinator steps: ${label} unavailable`, error);
    return fallback;
  }
}

type MarksResult = {
  marks: Partial<Record<StepKey, StepMark>>;
  available: boolean;
};

export async function readEventStepMarks(eventId: string): Promise<MarksResult> {
  const supabase = createServiceRoleSupabaseClient();
  const { data, error } = await supabase
    .from("event_step_marks")
    .select("step_key, status, marked_by, marked_at")
    .eq("event_id", eventId);

  if (error) {
    console.error("Coordinator steps: marks unavailable", error.message);
    return { marks: {}, available: false };
  }

  const marks: MarksResult["marks"] = {};
  for (const row of (data ?? []) as {
    step_key: string;
    status: StepMarkStatus;
    marked_by: string | null;
    marked_at: string;
  }[]) {
    if (!isStepKey(row.step_key)) continue;
    marks[row.step_key] = {
      status: row.status,
      markedBy: row.marked_by,
      markedAt: row.marked_at,
    };
  }
  return { marks, available: true };
}

// Ticks a step by hand, or changes a tick between done and N/A.
export async function setEventStepMark(params: {
  eventId: string;
  stepKey: string;
  status: StepMarkStatus;
  markedBy: string | null;
}): Promise<void> {
  const { eventId, stepKey, status, markedBy } = params;
  if (!isStepKey(stepKey) || !canMarkStep(stepKey)) {
    throw new Error("Unable to mark step: unknown step");
  }
  if (status === "na" && !canMarkStepNotApplicable(stepKey)) {
    throw new Error("Unable to mark step: N/A isn't offered on this step");
  }

  const supabase = createServiceRoleSupabaseClient();
  const { error } = await supabase.from("event_step_marks").upsert(
    {
      event_id: eventId,
      step_key: stepKey,
      status,
      marked_by: markedBy,
      marked_at: new Date().toISOString(),
    } as never,
    { onConflict: "event_id,step_key" },
  );
  if (error) throw new Error(`Unable to mark step: ${error.message}`);
}

export async function clearEventStepMark(params: {
  eventId: string;
  stepKey: string;
}): Promise<void> {
  if (!isStepKey(params.stepKey)) {
    throw new Error("Unable to clear step: unknown step");
  }
  const supabase = createServiceRoleSupabaseClient();
  const { error } = await supabase
    .from("event_step_marks")
    .delete()
    .eq("event_id", params.eventId)
    .eq("step_key", params.stepKey);
  if (error) throw new Error(`Unable to clear step: ${error.message}`);
}

function snippetNames(details: unknown): string[] {
  if (!details || typeof details !== "object") return [];
  const snippets = (details as { snippets?: unknown }).snippets;
  return Array.isArray(snippets)
    ? snippets.filter((name): name is string => typeof name === "string")
    : [];
}

// Snippets sent to this event's contact from the conversations drawer. A
// drawer opened from the event page logs the event id; one opened from an
// Opportunities card logs the opportunity id instead.
async function readSnippetsSent(event: AdminEventDetail): Promise<string[]> {
  const supabase = createServiceRoleSupabaseClient();
  const base = () =>
    supabase
      .from("integration_logs")
      .select("details")
      .in("event_type", SNIPPET_LOG_EVENT_TYPES)
      .eq("status", "success")
      .limit(500);

  const [byEvent, byOpportunity] = await Promise.all([
    base().eq("portal_event_id", event.id),
    event.ghlOpportunityId
      ? base()
          .is("portal_event_id", null)
          .eq("details->>ghl_opportunity_id", event.ghlOpportunityId)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (byEvent.error) throw new Error(byEvent.error.message);
  if (byOpportunity.error) throw new Error(byOpportunity.error.message);

  const rows = [...(byEvent.data ?? []), ...(byOpportunity.data ?? [])] as {
    details: unknown;
  }[];
  return [...new Set(rows.flatMap((row) => snippetNames(row.details)))];
}

async function readStage(
  opportunityId: string | null,
): Promise<{ stageName: string | null; status: string | null }> {
  if (!opportunityId) return { stageName: null, status: null };
  const [opportunity, pipeline] = await Promise.all([
    fetchOpportunity(opportunityId),
    fetchConfiguredPipeline(),
  ]);
  const stage = pipeline?.stages.find(
    (candidate) => candidate.id === opportunity?.pipelineStageId,
  );
  return {
    stageName: stage?.name ?? null,
    status: opportunity?.status ?? null,
  };
}

export async function loadCoordinatorSteps(
  event: AdminEventDetail,
): Promise<CoordinatorStepsData> {
  const contactId = event.ghlContactId;
  const [
    reservations,
    contracts,
    checklistSections,
    scheduleItems,
    vendors,
    uploads,
    stage,
    activity,
    snippetsSent,
    marks,
  ] = await Promise.all([
    soft("rooms", listEventReservations(event.id), []),
    soft("contracts", listEventContracts(event.id), []),
    soft("checklist", getEventChecklistSections(event.id), []),
    soft("schedule", getScheduleItems(event.id), []),
    soft("vendors", listEventVendors(event.id), []),
    soft("uploads", listEventUploads(event.id), []),
    soft("stage", readStage(event.ghlOpportunityId), {
      stageName: null,
      status: null,
    }),
    contactId
      ? readConversationActivity([contactId]).then(
          (byContact) => byContact.get(contactId) ?? null,
        )
      : Promise.resolve(null),
    soft("snippets", readSnippetsSent(event), []),
    readEventStepMarks(event.id),
  ]);

  const review: StepReviewCounts = {
    vendors: vendors.filter(isClientSubmittedVendorNeedingReview).length,
    uploads: uploads.filter(isClientUploadNeedingReview).length,
    facilitator: event.facilitatorStatus === "needs_review" ? 1 : 0,
    checklist: checklistSections.filter(
      (section) => section.status === "ready_for_review",
    ).length,
  };

  const now = Date.now();
  const steps = buildCoordinatorSteps({
    today: venueDay(now),
    now,
    createdAt: event.createdAt,
    eventDate: event.eventDate,
    eventEndDate: event.eventEndDate,
    expedited: event.expedited,
    inquirySource: event.inquirySource,
    salesforce:
      event.inquirySource === "salesforce" && event.salesforce
        ? salesforceContractState(event.salesforce.documents)
        : null,
    coordinatorName: event.coordinatorName,
    stageName: stage.stageName,
    opportunityStatus: stage.status,
    // The newest message a person wrote was staff's. A client who has
    // written since still counts through the deal's stage or a snippet.
    staffWroteByHand: activity?.lastHumanDirection === "outbound",
    snippetsSent,
    numberOfGuests: event.numberOfGuests,
    arrivalTime: event.arrivalTime,
    meetingLocation: event.meetingLocation,
    roomCount: reservations.length,
    contracts: contracts.map((contract) => ({
      status: contract.status,
      pandadocStatus: contract.pandadocStatus,
      payByCheckAt: contract.payByCheckAt,
    })),
    launched: event.status === "launched",
    checklistSectionCount: checklistSections.length,
    scheduleItemCount: scheduleItems.length,
    hasFacilitator:
      Boolean(event.facilitatorName) || event.facilitatorSameAsContact,
    reviewWaiting:
      review.vendors + review.uploads + review.facilitator + review.checklist,
    marks: marks.marks,
  });

  return { steps, review, marksAvailable: marks.available };
}
