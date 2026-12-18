import {
  calendarErrorResponse,
  requireStaffApiUser,
} from "@/lib/admin/calendar-api";
import { refreshEventFromVendors } from "@/lib/admin/event-refresh";

// Called by the event pages once they are showing: syncs the event from
// GoHighLevel and PandaDoc (skipped when done in the last two minutes) and
// says whether anything changed, so the page reloads only when it must.
// Staff only; any coordinator may view any event (decision 2026-11-30).
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ eventId: string }> },
) {
  try {
    await requireStaffApiUser();
    const { eventId } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(eventId)) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    return Response.json(await refreshEventFromVendors(eventId));
  } catch (error) {
    return calendarErrorResponse(error);
  }
}
