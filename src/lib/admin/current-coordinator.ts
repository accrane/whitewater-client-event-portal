import { listGhlUsers } from "@/lib/ghl/location-data";

import type { CurrentCoordinator, ViewScope } from "./event-filters";
import type { StaffUser } from "./session";

// The signed-in user as a coordinator: their login email plus the GHL user
// with that email, if any. Events store the coordinator in a snapshot
// written at assignment time, so matching may need the email, the GHL id,
// or the name (see isCurrentCoordinatorsEvent). Null when the login has no
// email, which hides "My events" and, for coordinators, shows nothing.
export async function resolveCurrentCoordinator(
  email: string | null | undefined,
): Promise<CurrentCoordinator | null> {
  if (!email) return null;
  const ghlUsers = await listGhlUsers();
  const match = ghlUsers.find(
    (ghlUser) => ghlUser.email?.trim().toLowerCase() === email.trim().toLowerCase(),
  );
  return { email, ghlUserId: match?.id ?? null, name: match?.name ?? null };
}

// Whose events count as "mine" for this request: the coordinator a manager
// is viewing as, or the one a coordinator switched to (view-as.ts), else the
// signed-in user.
export async function resolveStaffCoordinator(
  staff: StaffUser,
): Promise<CurrentCoordinator | null> {
  const chosen =
    staff.viewAs ??
    (staff.coordinatorView?.kind === "coordinator"
      ? staff.coordinatorView.coordinator
      : null);
  if (chosen) {
    return {
      email: chosen.email,
      ghlUserId: chosen.ghlUserId,
      name: chosen.name,
    };
  }
  return resolveCurrentCoordinator(staff.user.email);
}

// Whose work this request's lists show (Dashboard, Events, Opportunities,
// Contracts, Events Calendar): everyone's for a manager, or for a
// coordinator who chose All; otherwise one coordinator's (their own by
// default, or the one they switched to).
// `own` is true when the scope is the signed-in user's own work, and `whose`
// is what page descriptions call the scope ("Your", "Sarah Example's",
// "Every coordinator's").
export type StaffViewScope = ViewScope & { own: boolean; whose: string };

export async function resolveViewScope(
  staff: StaffUser,
): Promise<StaffViewScope> {
  const everyone =
    staff.role === "admin" || staff.coordinatorView?.kind === "all";
  if (everyone) {
    return { everyone, me: null, own: false, whose: "Every coordinator's" };
  }
  const me = await resolveStaffCoordinator(staff);
  const chosen =
    staff.viewAs ??
    (staff.coordinatorView?.kind === "coordinator"
      ? staff.coordinatorView.coordinator
      : null);
  return {
    everyone,
    me,
    own: !chosen,
    whose: chosen ? `${chosen.name ?? chosen.email}'s` : "Your",
  };
}
