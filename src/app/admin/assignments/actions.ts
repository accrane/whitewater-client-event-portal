"use server";

import { refresh } from "next/cache";

import { parseCalendarDateInput } from "@/lib/admin/calendar-date-rules";
import { deleteCalendarDate, saveCalendarDate } from "@/lib/admin/calendar-dates";
import { requireStaffUser } from "@/lib/admin/session";

// Add, edit and delete festival/blackout dates from the Events Calendar.
// Any staff member may: coordinators added these to Salesforce themselves.

export type CalendarDateActionResult = { ok: true } | { ok: false; error: string };

export async function saveCalendarDateAction(input: {
  id?: string | null;
  title: string;
  kind: string;
  startDate: string;
  endDate: string;
  notes: string;
}): Promise<CalendarDateActionResult> {
  const { user } = await requireStaffUser();
  const parsed = parseCalendarDateInput(input);
  if (!parsed.ok) return parsed;
  const id = typeof input.id === "string" && input.id ? input.id : null;
  const result = await saveCalendarDate(id, parsed.value, user.email ?? null);
  if (result.ok) refresh();
  return result;
}

export async function deleteCalendarDateAction(id: string): Promise<CalendarDateActionResult> {
  await requireStaffUser();
  if (typeof id !== "string" || !id) return { ok: false, error: "Nothing to delete." };
  const result = await deleteCalendarDate(id);
  if (result.ok) refresh();
  return result;
}
