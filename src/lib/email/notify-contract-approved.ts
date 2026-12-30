import "server-only";

import { buildContractApprovedEmail } from "@/lib/email/contract-approved";
import { sendEmail } from "@/lib/email";
import { getEventRecipient } from "@/lib/email/event-recipient";
import { appConfig, getOptionalEnv } from "@/lib/env";
import { logIntegrationEvent } from "@/lib/ghl/integration-log";
import type { Json } from "@/types/database";

// Emails the event's coordinator when a manager approves a contract. The
// contract sync calls it once per approval (it claims the change of status
// first). Never throws: a mail problem is logged (Integration Logs,
// `contract_approved_email`), and the bell still shows the approval.
export async function notifyContractApproved(contract: {
  id: string;
  eventId: string;
  name: string;
}): Promise<void> {
  const log = (
    status: "success" | "warning" | "error",
    message: string,
    details: Record<string, Json> = {},
  ) =>
    logIntegrationEvent({
      direction: "PANDADOC_TO_PORTAL",
      eventType: "contract_approved_email",
      portalEventId: contract.eventId,
      status,
      message,
      details: { contract_id: contract.id, ...details },
    });

  try {
    const event = await getEventRecipient(contract.eventId);

    if (!event.coordinatorEmail) {
      await log(
        "warning",
        "Approved email skipped: the event has no coordinator with an email address.",
      );
      return;
    }
    if (!getOptionalEnv("MAILGUN_API_KEY") || !getOptionalEnv("EMAIL_FROM")) {
      await log(
        "warning",
        "Approved email skipped: Mailgun is not configured in this environment.",
        { to: event.coordinatorEmail },
      );
      return;
    }

    const email = buildContractApprovedEmail({
      coordinatorName: event.coordinatorName,
      contractName: contract.name,
      eventName: event.eventName ?? "the event",
      contractsUrl: `${appConfig.portalBaseUrl.replace(/\/$/, "")}/admin/events/${contract.eventId}/contracts`,
    });
    await sendEmail({ to: event.coordinatorEmail, ...email });
    await log("success", "Emailed the coordinator about the approved contract.", {
      to: event.coordinatorEmail,
      subject: email.subject,
    });
  } catch (error) {
    await log("error", "Failed emailing the coordinator about the approved contract.", {
      error: error instanceof Error ? error.message : String(error),
    }).catch(() => undefined);
  }
}
