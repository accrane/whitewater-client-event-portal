"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { requireStaffUser } from "@/lib/admin/session";
import {
  COORDINATOR_VIEW_COOKIE,
  serializeCoordinatorView,
  serializeViewAs,
  VIEW_AS_COOKIE,
  VIEW_AS_MAX_AGE_SECONDS,
} from "@/lib/admin/view-as";
import { listViewAsCoordinators } from "@/lib/admin/view-as-coordinators";
import { createServerSupabaseClient } from "@/lib/supabase/server";

// Managers only: see the portal as one coordinator login does (view-as.ts).
// The login is looked up here rather than trusted from the form.
export async function startViewAsAction(formData: FormData) {
  const staff = await requireStaffUser();
  if (staff.realRole !== "admin") redirect("/admin");

  const userId = String(formData.get("userId") ?? "");
  const coordinator = (await listViewAsCoordinators()).find(
    (candidate) => candidate.userId === userId,
  );
  if (!coordinator) redirect("/admin");

  (await cookies()).set(
    VIEW_AS_COOKIE,
    serializeViewAs({
      email: coordinator.email,
      ghlUserId: coordinator.ghlUserId,
      name: coordinator.name,
    }),
    {
      httpOnly: true,
      maxAge: VIEW_AS_MAX_AGE_SECONDS,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
  );
  // Re-render where they are; a manager-only page sends them to the
  // dashboard by itself, as it would a coordinator.
  refresh();
}

export async function stopViewAsAction() {
  (await cookies()).delete(VIEW_AS_COOKIE);
  refresh();
}

// Coordinators only: choose whose work the lists show (view-as.ts) — "self"
// (the default), "all", or another coordinator login's user id, looked up
// here rather than trusted from the form. Only what is listed changes; the
// role doesn't.
export async function setCoordinatorViewAction(formData: FormData) {
  const staff = await requireStaffUser();
  if (staff.realRole !== "coordinator") redirect("/admin");

  const target = String(formData.get("target") ?? "self");
  const cookieStore = await cookies();
  const options = {
    httpOnly: true,
    maxAge: VIEW_AS_MAX_AGE_SECONDS,
    path: "/",
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
  };

  if (target === "all") {
    cookieStore.set(
      COORDINATOR_VIEW_COOKIE,
      serializeCoordinatorView({ kind: "all" }),
      options,
    );
  } else {
    const coordinator =
      target === "self"
        ? null
        : (await listViewAsCoordinators()).find(
            (candidate) => candidate.userId === target,
          );
    if (!coordinator || coordinator.userId === staff.user.id) {
      cookieStore.delete(COORDINATOR_VIEW_COOKIE);
    } else {
      cookieStore.set(
        COORDINATOR_VIEW_COOKIE,
        serializeCoordinatorView({
          kind: "coordinator",
          coordinator: {
            email: coordinator.email,
            ghlUserId: coordinator.ghlUserId,
            name: coordinator.name,
          },
        }),
        options,
      );
    }
  }
  refresh();
}

export async function logoutAction() {
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut();
  (await cookies()).delete(VIEW_AS_COOKIE);
  (await cookies()).delete(COORDINATOR_VIEW_COOKIE);

  redirect("/admin/login");
}
