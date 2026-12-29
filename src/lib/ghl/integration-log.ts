import { buildIntegrationError, vendorStatus } from "@/lib/observability/integration-error";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { Database, Json } from "@/types/database";

type IntegrationStatus = Database["public"]["Enums"]["integration_status"];
type IntegrationDirection = Database["public"]["Enums"]["integration_direction"];

type IntegrationLogInsert = {
  direction: IntegrationDirection;
  event_type: string;
  ghl_location_id: string | null;
  ghl_event_record_id: string | null;
  portal_event_id: string | null;
  status: IntegrationStatus;
  message: string;
  details: NonNullable<Json>;
};

export type LogIntegrationEventArgs = {
  direction?: IntegrationDirection;
  eventType: string;
  ghlLocationId?: string | null;
  ghlEventRecordId?: string | null;
  portalEventId?: string | null;
  status: IntegrationStatus;
  message: string;
  details?: NonNullable<Json>;
};

export async function logIntegrationEvent({
  direction = "GHL_TO_PORTAL",
  eventType,
  ghlLocationId,
  ghlEventRecordId,
  portalEventId,
  status,
  message,
  details = {},
}: LogIntegrationEventArgs) {
  const supabase = createServiceRoleSupabaseClient();
  const insertPayload: IntegrationLogInsert = {
    direction,
    event_type: eventType,
    ghl_location_id: ghlLocationId ?? null,
    ghl_event_record_id: ghlEventRecordId ?? null,
    portal_event_id: portalEventId ?? null,
    status,
    message,
    details,
  };

  const { error } = await supabase
    .from("integration_logs")
    .insert(insertPayload);

  if (error) {
    console.error("Failed writing integration log", error.message);
  }

  if (status === "error") {
    await reportIntegrationError({ direction, eventType, portalEventId, message, details });
  }
}

// Background syncs (GHL, PandaDoc, Mailgun) log failures here instead of
// throwing, so nobody sees them unless they open System. Send each one to
// Sentry as well. Details are left out (they can hold client contact data)
// except the vendor's HTTP status, which also keeps a 403 and a 500 from the
// same step in separate Sentry issues.
async function reportIntegrationError(args: {
  direction: IntegrationDirection;
  eventType: string;
  portalEventId?: string | null;
  message: string;
  details: NonNullable<Json>;
}) {
  if (!process.env.SENTRY_DSN && !process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  // Made before the import below so the stack still names the caller.
  const error = buildIntegrationError(args.eventType, args.message);
  const status = vendorStatus(args.details);
  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.captureException(error, {
      level: "error",
      tags: {
        source: "integration_log",
        event_type: args.eventType,
        direction: args.direction,
        ...(status ? { vendor_status: status } : {}),
      },
      extra: { portalEventId: args.portalEventId ?? null },
      fingerprint: ["integration_log", args.eventType, ...(status ? [status] : [])],
    });
  } catch (reportError) {
    console.error("Failed reporting integration error to Sentry", reportError);
  }
}
