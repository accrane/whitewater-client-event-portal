import { notFound } from "next/navigation";

import { AdminShell } from "@/components/admin/admin-shell";
import { EventTabs } from "@/components/admin/event-tabs";
import { getAdminEventById } from "@/lib/admin/events";
import { getEventChecklistSections } from "@/lib/admin/checklist-sections";
import { buildMergeTagContext } from "@/lib/merge-tags";
import { requireStaffUser } from "@/lib/admin/session";

import { ChecklistBuilder } from "./checklist-builder";

type AdminChecklistPageProps = {
  params: Promise<{ eventId: string }>;
};

export default async function AdminChecklistPage({
  params,
}: AdminChecklistPageProps) {
  const staff = await requireStaffUser();
  const { user } = staff;

  const { eventId } = await params;
  const event = await getAdminEventById(eventId);

  if (!event) {
    notFound();
  }

  const sections = await getEventChecklistSections(eventId);

  return (
    <AdminShell
      actions={<EventTabs current="checklist" eventId={eventId} event={event} />}
      backHref="/admin/events"
      backLabel="Back to events"
      description="Build the client-facing checklist as FAQ-style sections. Each section has a title clients expand for details on what they need to do."
      eyebrow="Checklist"
      title={event.eventName}
      userEmail={user.email}
    >
      <ChecklistBuilder
        canEditTemplate={staff.role === "admin"}
        eventId={eventId}
        mergeContext={buildMergeTagContext(event)}
        sections={sections}
      />
    </AdminShell>
  );
}
