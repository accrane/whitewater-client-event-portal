import { listNotifications } from "@/lib/admin/notifications";
import { getStaffUser } from "@/lib/admin/session";

// Feeds the bell in the admin top bar: what needs the signed-in person's
// attention (lib/admin/notification-rules.ts decides who sees what).
export async function GET() {
  const staff = await getStaffUser();
  if (!staff) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return Response.json(await listNotifications(staff));
  } catch (error) {
    console.error("Notifications failed", error);
    return Response.json({ error: "Unable to load notifications" }, { status: 500 });
  }
}
