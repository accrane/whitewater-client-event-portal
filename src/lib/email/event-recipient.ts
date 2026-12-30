import "server-only";

import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

// The coordinator and event name from the event's snapshot. events.ts has
// the full parser, but it sits above the contracts module that calls this
// one, so the read stays here (as notify-coordinator-assigned does).
function readSnapshot(snapshot: Json) {
  const raw =
    snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)
      ? (snapshot as Record<string, Json | undefined>)
      : {};
  const text = (value: Json | undefined) =>
    typeof value === "string" && value.trim() ? value.trim() : null;
  const planner =
    raw.planner && typeof raw.planner === "object" && !Array.isArray(raw.planner)
      ? (raw.planner as Record<string, Json | undefined>)
      : null;
  return {
    eventName: text(raw.eventName),
    coordinatorName: text(planner?.name),
    coordinatorEmail: text(planner?.email),
  };
}

// Who a contract email about this event goes to, and what to call the event.
export async function getEventRecipient(eventId: string) {
  const { data, error } = await createServiceRoleSupabaseClient()
    .from("events")
    .select("ghl_snapshot")
    .eq("id", eventId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return readSnapshot((data?.ghl_snapshot ?? null) as Json);
}
