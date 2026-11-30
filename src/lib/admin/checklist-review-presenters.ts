import type { Database } from "@/types/database";

type ChecklistSectionStatus =
  Database["public"]["Enums"]["checklist_section_status"];

type ChecklistReviewEventSource = {
  event_id: string;
  status: ChecklistSectionStatus;
};

// Checklist sections the client marked ready for review, counted per event.
export function buildChecklistReviewCountsByEvent(
  sections: ChecklistReviewEventSource[],
): Map<string, number> {
  const counts = new Map<string, number>();

  for (const section of sections) {
    if (section.status !== "ready_for_review") {
      continue;
    }

    counts.set(section.event_id, (counts.get(section.event_id) ?? 0) + 1);
  }

  return counts;
}
