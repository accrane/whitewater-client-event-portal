import "server-only";

import { buildContractRejectedEmail } from "@/lib/email/contract-rejected";
import { sendEmail } from "@/lib/email";
import { appConfig, getOptionalEnv } from "@/lib/env";
import { logIntegrationEvent } from "@/lib/ghl/integration-log";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

// Emails the event's coordinator when a manager rejects a contract in
// PandaDoc's approval step. Called from the contract sync; never throws —
// a mail problem is logged (Integration Logs, `contract_rejected_email`)
// and the sync carries on. Returns true when the email went out, so the
// caller can stamp rejection_notified_at and not send it twice.

// The coordinator and event name from the event's snapshot. events.ts has
// the full parser, but it sits above the contracts module that calls this
// one, so the read stays local (as notify-coordinator-assigned does).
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

export async function notifyContractRejected(contract: {
  id: string;
  eventId: string;
  name: string;
  reviewNotes: string | null;
  rejectedBy: string | null;
}): Promise<boolean> {
  const log = (
    status: "success" | "warning" | "error",
    message: string,
    details: Record<string, Json> = {},
  ) =>
    logIntegrationEvent({
      direction: "PANDADOC_TO_PORTAL",
      eventType: "contract_rejected_email",
      portalEventId: contract.eventId,
      status,
      message,
      details: { contract_id: contract.id, ...details },
    });

  try {
    const supabase = createServiceRoleSupabaseClient();
    const { data, error } = await supabase
      .from("events")
      .select("ghl_snapshot")
      .eq("id", contract.eventId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const event = readSnapshot((data?.ghl_snapshot ?? null) as Json);

    if (!event.coordinatorEmail) {
      await log(
        "warning",
        "Rejection email skipped: the event has no coordinator with an email address.",
      );
      return false;
    }
    if (!getOptionalEnv("MAILGUN_API_KEY") || !getOptionalEnv("EMAIL_FROM")) {
      await log(
        "warning",
        "Rejection email skipped: Mailgun is not configured in this environment.",
        { to: event.coordinatorEmail },
      );
      return false;
    }

    const email = buildContractRejectedEmail({
      coordinatorName: event.coordinatorName,
      contractName: contract.name,
      eventName: event.eventName ?? "the event",
      rejectedBy: contract.rejectedBy,
      notes: contract.reviewNotes,
      contractsUrl: `${appConfig.portalBaseUrl.replace(/\/$/, "")}/admin/events/${contract.eventId}/contracts`,
    });
    await sendEmail({ to: event.coordinatorEmail, ...email });
    await log("success", "Emailed the coordinator about the rejected contract.", {
      to: event.coordinatorEmail,
      subject: email.subject,
    });
    return true;
  } catch (error) {
    await log("error", "Failed emailing the coordinator about the rejected contract.", {
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}
