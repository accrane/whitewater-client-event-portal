import {
  calendarErrorResponse,
  requireStaffApiUser,
} from "@/lib/admin/calendar-api";
import { getEventCoordinatorName } from "@/lib/admin/events";
import { canAssignCoordinators, getUserRole } from "@/lib/admin/roles";
import {
  deleteReservation,
  getReservation,
  updateReservation,
} from "@/lib/admin/room-calendar";
import { triggerPlanningStageForEvent } from "@/lib/ghl/planning-trigger";
import type { Database } from "@/types/database";

type ReservationUpdate = Database["public"]["Tables"]["reservations"]["Update"];

type RouteParams = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteParams) {
  try {
    await requireStaffApiUser();
    const { id } = await params;
    return Response.json(await getReservation(id));
  } catch (error) {
    return calendarErrorResponse(error);
  }
}

export async function PUT(request: Request, { params }: RouteParams) {
  try {
    const user = await requireStaffApiUser();
    const { id } = await params;
    const patch = (await request.json()) as ReservationUpdate;
    const before = await getReservation(id);
    // Only managers change a reservation's coordinator. A coordinator's edit
    // keeps it, unless they link a different event, which brings that
    // event's coordinator.
    if (!canAssignCoordinators(getUserRole(user))) {
      delete patch.coordinator_id;
      delete patch.coordinator_name;
      if (patch.event_id && patch.event_id !== before.event_id) {
        patch.coordinator_name = await getEventCoordinatorName(patch.event_id);
      }
    }
    const updated = await updateReservation(id, patch);

    // Linking a portal event to a block is what moves its GHL opportunity
    // into Planning; only fire when the link is new.
    if (updated.event_id && updated.event_id !== before.event_id) {
      await triggerPlanningStageForEvent(updated.event_id);
    }

    return Response.json(updated);
  } catch (error) {
    return calendarErrorResponse(error);
  }
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  try {
    await requireStaffApiUser();
    const { id } = await params;
    await deleteReservation(id);
    return new Response(null, { status: 204 });
  } catch (error) {
    return calendarErrorResponse(error);
  }
}
