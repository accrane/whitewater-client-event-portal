import {
  calendarErrorResponse,
  requireStaffApiUser,
} from "@/lib/admin/calendar-api";
import { markContactRepliesSeen } from "@/lib/ghl/replies";

// Clears the "New reply" flag for a conversation that was loaded with
// ?peek=1, once the coordinator actually uses the panel. `readAt` is the time
// the load returned, so a reply that came in since stays flagged.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ contactId: string }> },
) {
  try {
    await requireStaffApiUser();
    const { contactId } = await params;
    const { readAt } = (await request.json()) as { readAt?: unknown };
    const time = typeof readAt === "string" ? Date.parse(readAt) : NaN;
    if (Number.isNaN(time)) {
      return Response.json({ error: "Missing readAt." }, { status: 400 });
    }
    await markContactRepliesSeen(
      contactId,
      new Date(Math.min(time, Date.now())).toISOString(),
    );
    return Response.json({ ok: true });
  } catch (error) {
    return calendarErrorResponse(error);
  }
}
