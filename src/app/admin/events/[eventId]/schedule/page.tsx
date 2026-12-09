import { notFound } from "next/navigation";

import { AdminShell } from "@/components/admin/admin-shell";
import { EventTabs } from "@/components/admin/event-tabs";
import { getAdminEventById } from "@/lib/admin/events";
import { getScheduleItems } from "@/lib/admin/event-schedule";
import { buildMergeTagContext } from "@/lib/merge-tags";
import { requireStaffUser } from "@/lib/admin/session";

import { ScheduleBuilder } from "./schedule-builder";

type AdminSchedulePageProps = {
  params: Promise<{ eventId: string }>;
};

export default async function AdminSchedulePage({
  params,
}: AdminSchedulePageProps) {
  const staff = await requireStaffUser();
  const { user } = staff;

  const { eventId } = await params;
  const event = await getAdminEventById(eventId);

  if (!event) {
    notFound();
  }

  const items = await getScheduleItems(eventId);

  return (
    <AdminShell
      actions={<EventTabs current="schedule" eventId={eventId} event={event} />}
      backHref="/admin/events"
      backLabel="Back to events"
      description="Build the client-facing schedule as a timeline of tiles. Each tile has a title, description, and optional notes with images."
      eyebrow="Schedule & Notes"
      title={event.eventName}
      userEmail={user.email}
    >
      <ScheduleBuilder
        canEditTemplate={staff.role === "admin"}
        eventId={eventId}
        items={items}
        mergeContext={buildMergeTagContext(event)}
      />
    </AdminShell>
  );
}
