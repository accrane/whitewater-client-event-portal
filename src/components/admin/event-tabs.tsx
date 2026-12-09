import Link from "next/link";

import { buttonClasses } from "@/components/ui/button";
import { isSalesforceOnlyEvent } from "@/lib/salesforce/calendar-events";

// The tab row every event screen carries in its header. Each tab is its own
// page; the row only marks which one is showing. Links that open an event
// (the Events list, dashboard, Opportunities cards, the assignment email)
// land on Coordinator Steps.

export type EventTab = "steps" | "details" | "contracts" | "checklist" | "schedule";

const TABS: { key: EventTab; label: string; path: string }[] = [
  { key: "steps", label: "Coordinator Steps", path: "/steps" },
  { key: "details", label: "Event Details", path: "" },
  { key: "contracts", label: "Contracts", path: "/contracts" },
  { key: "checklist", label: "Checklist", path: "/checklist" },
  { key: "schedule", label: "Schedule & Notes", path: "/schedule" },
];

export function EventTabs({
  eventId,
  current,
  event,
}: {
  eventId: string;
  current: EventTab;
  // Leaves out Contracts on an event that came from Salesforce and isn't in
  // GHL yet (isSalesforceOnlyEvent): its contracts are in Salesforce.
  event?: { sfOpportunityId: string | null; ghlOpportunityId: string | null };
}) {
  const tabs =
    event && isSalesforceOnlyEvent(event) && current !== "contracts"
      ? TABS.filter((tab) => tab.key !== "contracts")
      : TABS;
  return (
    <nav aria-label="Event sections" className="flex flex-wrap items-center gap-2">
      {tabs.map((tab) => (
        <Link
          aria-current={tab.key === current ? "page" : undefined}
          className={buttonClasses(tab.key === current ? "primary" : "secondary")}
          href={`/admin/events/${eventId}${tab.path}`}
          key={tab.key}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
