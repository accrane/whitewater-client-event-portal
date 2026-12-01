"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  clearEventStepMark,
  setEventStepMark,
} from "@/lib/admin/coordinator-steps-data";
import { requireStaffUser } from "@/lib/admin/session";

function read(formData: FormData, name: string): string {
  return String(formData.get(name) || "").trim();
}

// Ticks a Coordinator Step by hand ("done", or "na" where that's offered).
export async function markStepAction(formData: FormData) {
  const eventId = read(formData, "eventId");
  const stepKey = read(formData, "stepKey");
  const status = read(formData, "status") === "na" ? "na" : "done";

  if (!eventId || !stepKey) {
    throw new Error("Unable to mark step: missing event or step");
  }

  const { user } = await requireStaffUser();
  await setEventStepMark({
    eventId,
    stepKey,
    status,
    markedBy: user.email ?? null,
  });

  revalidatePath(`/admin/events/${eventId}/steps`);
  redirect(`/admin/events/${eventId}/steps`);
}

// Takes a hand tick back off.
export async function clearStepAction(formData: FormData) {
  const eventId = read(formData, "eventId");
  const stepKey = read(formData, "stepKey");

  if (!eventId || !stepKey) {
    throw new Error("Unable to clear step: missing event or step");
  }

  await requireStaffUser();
  await clearEventStepMark({ eventId, stepKey });

  revalidatePath(`/admin/events/${eventId}/steps`);
  redirect(`/admin/events/${eventId}/steps`);
}
