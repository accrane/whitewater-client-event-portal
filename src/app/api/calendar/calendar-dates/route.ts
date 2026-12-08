import {
  calendarErrorResponse,
  requireStaffApiUser,
} from "@/lib/admin/calendar-api";
import { listCalendarDates } from "@/lib/admin/calendar-dates";

// Festival/blackout dates for the Room Calendar's visible range
// (?from=YYYY-MM-DD&to=YYYY-MM-DD). Added and edited on the Events Calendar.
export async function GET(request: Request) {
  try {
    await requireStaffApiUser();
    const params = new URL(request.url).searchParams;
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const from = params.get("from") ?? "";
    const to = params.get("to") ?? "";
    if (!day.test(from) || !day.test(to)) {
      return Response.json({ error: "from and to are required (YYYY-MM-DD)." }, { status: 400 });
    }
    return Response.json(await listCalendarDates({ from, to }));
  } catch (error) {
    return calendarErrorResponse(error);
  }
}
