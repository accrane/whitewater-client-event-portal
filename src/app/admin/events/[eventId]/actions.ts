"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import {
  applyChecklistTemplateToEvent,
  updateEventChecklistItem,
} from "@/lib/admin/checklist-templates";
import {
  deleteAdminEvent,
  markEventFacilitatorConfirmed,
  markEventUploadReviewed,
  markEventVendorReviewed,
  saveEventFacilitator,
  setEventHiddenPortalCards,
  updateEventCoordinator,
  updateEventSummary,
} from "@/lib/admin/events";
import {
  changeEventDates,
  type ChangeEventDatesOutcome,
  type NewRoom,
  type RoomChange,
} from "@/lib/admin/event-dates";
import {
  listMealCatalogItems,
  saveEventMealPlan,
  type MealCatalogResult,
  type SaveMealPlanResult,
} from "@/lib/admin/meal-plan";
import { prepareAdminPortalLaunch } from "@/lib/admin/portal-launch";
import { setEventReservationsStatus } from "@/lib/admin/room-calendar";
import { getUserRole } from "@/lib/admin/users";
import { requireStaffUser } from "@/lib/admin/session";

const launchConfirmationValue = "coordinator-approved-launch";

export async function launchPortalAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "").trim();
  const confirmation = String(formData.get("launchConfirmation") || "").trim();

  if (!eventId) {
    throw new Error("Unable to launch portal: missing event ID");
  }

  if (confirmation !== launchConfirmationValue) {
    throw new Error("Unable to launch portal: coordinator approval confirmation missing");
  }

  await requireStaffUser();

  await prepareAdminPortalLaunch(eventId);

  revalidatePath("/admin");
  revalidatePath("/admin/events");
  revalidatePath(`/admin/events/${eventId}`);

  redirect(`/admin/events/${eventId}?launched=1`);
}

// Saves the whole Event summary form. Value is admin-only: coordinators never see
// the input, and a non-admin submission with a value key is ignored here.
export async function updateEventDetailsAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "").trim();

  if (!eventId) {
    throw new Error("Unable to update event details: missing event ID");
  }

  const { user } = await requireStaffUser();

  const arrivalTime = String(formData.get("arrivalTime") || "").trim();
  const meetingLocation = String(formData.get("meetingLocation") || "").trim();

  const parseCount = (name: string, label: string): number | null => {
    const raw = String(formData.get(name) || "").trim();
    const count = raw ? Number.parseInt(raw, 10) : null;

    if (count !== null && (!Number.isFinite(count) || count < 0)) {
      throw new Error(`Unable to update event details: enter a valid ${label}`);
    }
    return count;
  };

  const numberOfGuests = parseCount("numberOfGuests", "guest count");
  const activityPassCount = parseCount("activityPassCount", "activity pass count");
  const numberOfParkingPasses = parseCount(
    "numberOfParkingPasses",
    "number of parking passes",
  );
  const numberOfStorageBins = parseCount(
    "numberOfStorageBins",
    "number of storage bins",
  );

  const isAdmin = getUserRole(user) === "admin";
  let value: number | null | undefined;

  if (isAdmin && formData.has("value")) {
    const rawValue = String(formData.get("value") || "").trim();
    value = rawValue ? Number.parseFloat(rawValue) : null;

    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      throw new Error("Unable to update event details: enter a valid value");
    }
  }

  await updateEventSummary(eventId, {
    arrivalTime: arrivalTime || null,
    meetingLocation: meetingLocation || null,
    numberOfGuests,
    activityPassCount,
    numberOfParkingPasses,
    numberOfStorageBins,
    ...(value !== undefined ? { value } : {}),
  });

  revalidatePath(`/admin/events/${eventId}`);
  redirect(`/admin/events/${eventId}?details=1`);
}

// Saves the event facilitator from the admin event page. A coordinator-entered
// facilitator is trusted, so it lands as confirmed and mirrors straight to
// GHL (custom fields + tagged contact).
export async function updateEventFacilitatorAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "").trim();

  if (!eventId) {
    throw new Error("Unable to update facilitator: missing event ID");
  }

  await requireStaffUser();

  const name = String(formData.get("facilitatorName") || "").trim();
  const email = String(formData.get("facilitatorEmail") || "").trim();
  const phone = String(formData.get("facilitatorPhone") || "").trim();
  const sameAsContact = formData.get("sameAsContact") === "on";

  await saveEventFacilitator(
    eventId,
    {
      name: name || null,
      email: email || null,
      phone: phone || null,
      sameAsContact,
    },
    "confirmed",
  );

  revalidatePath(`/admin/events/${eventId}`);
  redirect(`/admin/events/${eventId}?facilitator=saved`);
}

// Saves the Client Card switches: the full list of portal cards hidden on
// this event. Called on every Show / Hide click, so it does not redirect.
export async function updatePortalCardsAction(
  eventId: string,
  hidden: string[],
): Promise<void> {
  const trimmedEventId = String(eventId || "").trim();

  if (!trimmedEventId) {
    throw new Error("Unable to update client portal cards: missing event ID");
  }

  await requireStaffUser();

  await setEventHiddenPortalCards(trimmedEventId, hidden);

  revalidatePath(`/admin/events/${trimmedEventId}`);
}

// The catering items offered in the event's menu builder, read from PandaDoc
// when the coordinator opens the picker.
export async function loadMealCatalogAction(): Promise<MealCatalogResult> {
  await requireStaffUser();
  return listMealCatalogItems();
}

// Saves the "Meal times and selections" box. Returns the plan as stored so
// the form shows the catalog's names and prices, not what was typed.
export async function saveMealPlanAction(
  eventId: string,
  plan: unknown,
): Promise<SaveMealPlanResult> {
  const trimmedEventId = String(eventId || "").trim();

  if (!trimmedEventId) {
    return { ok: false, error: "Unable to save the menu: missing event ID" };
  }

  await requireStaffUser();

  const result = await saveEventMealPlan(trimmedEventId, plan);
  if (result.ok) {
    revalidatePath(`/admin/events/${trimmedEventId}`);
  }
  return result;
}

export async function reviewFacilitatorAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "").trim();

  if (!eventId) {
    throw new Error("Unable to review facilitator: missing event ID");
  }

  await requireStaffUser();

  await markEventFacilitatorConfirmed(eventId);

  revalidatePath(`/admin/events/${eventId}`);
  redirect(`/admin/events/${eventId}?facilitator=reviewed`);
}

// Reassigns the coordinator (GHL assigned user) from the Event summary tile.
export async function updateEventCoordinatorAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "").trim();
  const ghlUserId = String(formData.get("ghlUserId") || "").trim();

  if (!eventId) {
    throw new Error("Unable to update coordinator: missing event ID");
  }

  if (!ghlUserId) {
    throw new Error("Unable to update coordinator: select a coordinator");
  }

  const { user } = await requireStaffUser();

  await updateEventCoordinator(eventId, ghlUserId, user.email ?? null);

  revalidatePath("/admin");
  revalidatePath("/admin/events");
  revalidatePath("/admin/assignments");
  revalidatePath(`/admin/events/${eventId}`);

  redirect(`/admin/events/${eventId}?coordinator=updated`);
}

const deleteConfirmationValue = "delete-event-confirmed";

export async function deleteEventAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "").trim();
  const confirmation = String(formData.get("deleteConfirmation") || "").trim();

  if (!eventId) {
    throw new Error("Unable to delete event: missing event ID");
  }

  if (confirmation !== deleteConfirmationValue) {
    throw new Error("Unable to delete event: confirmation missing");
  }

  await requireStaffUser();

  await deleteAdminEvent(eventId);

  revalidatePath("/admin");
  revalidatePath("/admin/events");
  revalidatePath("/admin/calendar");

  redirect("/admin/events?deleted=1");
}

export async function applyChecklistTemplateAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "").trim();
  const templateId = String(formData.get("templateId") || "").trim();

  if (!eventId) {
    throw new Error("Unable to apply checklist template: missing event ID");
  }

  if (!templateId) {
    throw new Error("Unable to apply checklist template: missing template ID");
  }

  await requireStaffUser();

  await applyChecklistTemplateToEvent({ eventId, templateId });

  revalidatePath("/admin");
  revalidatePath("/admin/events");
  revalidatePath(`/admin/events/${eventId}`);

  redirect(`/admin/events/${eventId}?checklist=applied`);
}

export async function updateChecklistItemAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "").trim();
  const itemId = String(formData.get("itemId") || "").trim();
  const title = String(formData.get("title") || "").trim();
  const descriptionValue = formData.get("description");
  const description =
    typeof descriptionValue === "string" ? descriptionValue : null;
  const status = String(formData.get("status") || "").trim();

  if (!eventId) {
    throw new Error("Unable to update checklist item: missing event ID");
  }

  if (!itemId) {
    throw new Error("Unable to update checklist item: missing checklist item ID");
  }

  const { user } = await requireStaffUser();

  await updateEventChecklistItem({
    clientVisible: formData.get("clientVisible") === "on",
    completedBy: user.email ?? null,
    description,
    eventId,
    itemId,
    required: formData.get("required") === "on",
    status,
    title,
  });

  revalidatePath("/admin");
  revalidatePath("/admin/events");
  revalidatePath(`/admin/events/${eventId}`);

  redirect(`/admin/events/${eventId}?checklist=updated`);
}

export type ChangeEventDatesFormInput = {
  startDate: string;
  endDate: string | null;
  roomChanges: RoomChange[];
  newRooms: NewRoom[];
};

// The event dates dialog: new first/last day, what happens to each room,
// and rooms to add (see changeEventDates). Returns the outcome for the
// dialog to show.
export async function changeEventDatesAction(
  eventId: string,
  input: ChangeEventDatesFormInput,
): Promise<ChangeEventDatesOutcome> {
  const { user } = await requireStaffUser();

  const roomChanges: RoomChange[] = [];
  for (const raw of Array.isArray(input?.roomChanges) ? input.roomChanges : []) {
    const change = raw as Partial<Record<string, unknown>>;
    const reservationId =
      typeof change.reservationId === "string" ? change.reservationId : "";
    if (!reservationId) continue;
    if (change.action === "release") {
      roomChanges.push({ reservationId, action: "release" });
    } else if (
      change.action === "move" &&
      typeof change.day === "string" &&
      typeof change.roomId === "string"
    ) {
      roomChanges.push({
        reservationId,
        action: "move",
        day: change.day,
        roomId: change.roomId,
      });
    }
  }

  const newRooms: NewRoom[] = [];
  for (const raw of Array.isArray(input?.newRooms) ? input.newRooms : []) {
    const room = raw as Partial<Record<string, unknown>>;
    if (
      typeof room.day === "string" &&
      typeof room.roomId === "string" &&
      typeof room.startTime === "string" &&
      typeof room.endTime === "string"
    ) {
      newRooms.push({
        day: room.day,
        roomId: room.roomId,
        startTime: room.startTime,
        endTime: room.endTime,
      });
    }
  }

  const outcome = await changeEventDates({
    eventId,
    startDate: typeof input?.startDate === "string" ? input.startDate : "",
    endDate: typeof input?.endDate === "string" ? input.endDate : null,
    roomChanges,
    newRooms,
    changedBy: user.email ?? null,
  });

  if (outcome.ok) {
    revalidatePath("/admin");
    revalidatePath("/admin/events");
    revalidatePath("/admin/calendar");
    revalidatePath("/admin/assignments");
    revalidatePath(`/admin/events/${eventId}`);
    revalidatePath(`/admin/events/${eventId}/contracts`);
  }
  return outcome;
}

// Flips one linked room reservation (or all of them, when no reservationId
// is submitted) between held and booked.
export async function updateRoomBookingStatusAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "").trim();
  const reservationId = String(formData.get("reservationId") || "").trim();
  const status = String(formData.get("status") || "").trim();

  if (!eventId) {
    throw new Error("Unable to update room booking: missing event ID");
  }

  if (status !== "held" && status !== "booked") {
    throw new Error("Unable to update room booking: invalid status");
  }

  await requireStaffUser();

  await setEventReservationsStatus({
    eventId,
    status,
    reservationId: reservationId || undefined,
  });

  revalidatePath("/admin/calendar");
  revalidatePath("/admin/assignments");
  revalidatePath(`/admin/events/${eventId}`);

  redirect(`/admin/events/${eventId}?bookings=${status}`);
}

export async function reviewVendorSubmissionAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "").trim();
  const vendorId = String(formData.get("vendorId") || "").trim();

  if (!eventId) {
    throw new Error("Unable to review vendor submission: missing event ID");
  }

  if (!vendorId) {
    throw new Error("Unable to review vendor submission: missing vendor ID");
  }

  const { user } = await requireStaffUser();

  await markEventVendorReviewed({
    eventId,
    reviewedBy: user.email ?? null,
    vendorId,
  });

  revalidatePath("/admin");
  revalidatePath("/admin/events");
  revalidatePath(`/admin/events/${eventId}`);

  redirect(`/admin/events/${eventId}?vendor=reviewed`);
}

export async function reviewUploadAction(formData: FormData) {
  const eventId = String(formData.get("eventId") || "").trim();
  const uploadId = String(formData.get("uploadId") || "").trim();

  if (!eventId) {
    throw new Error("Unable to review upload: missing event ID");
  }

  if (!uploadId) {
    throw new Error("Unable to review upload: missing upload ID");
  }

  const { user } = await requireStaffUser();

  await markEventUploadReviewed({
    eventId,
    reviewedBy: user.email ?? null,
    uploadId,
  });

  revalidatePath("/admin");
  revalidatePath("/admin/events");
  revalidatePath(`/admin/events/${eventId}`);

  redirect(`/admin/events/${eventId}?upload=reviewed`);
}
