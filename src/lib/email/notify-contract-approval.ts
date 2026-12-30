import "server-only";

import { buildContractApprovalEmail, parseEmailList } from "@/lib/email/contract-approval";
import { sendEmail } from "@/lib/email";
import { appConfig, getOptionalEnv } from "@/lib/env";
import { logIntegrationEvent } from "@/lib/ghl/integration-log";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";

// Emails the managers who approve contracts when one starts waiting for
// approval. The contract sync calls it once per wait (it claims the change of
// status first). Never throws: a mail problem is logged (Integration Logs,
// `contract_approval_email`), and the bell still lists the contract.
export async function notifyContractApproval(contract: {
  id: string;
  eventId: string;
  name: string;
  submittedBy: string | null;
  total: number | null;
  pandadocUrl: string | null;
}): Promise<void> {
  const log = (
    status: "success" | "warning" | "error",
    message: string,
    details: Record<string, Json> = {},
  ) =>
    logIntegrationEvent({
      direction: "PANDADOC_TO_PORTAL",
      eventType: "contract_approval_email",
      portalEventId: contract.eventId,
      status,
      message,
      details: { contract_id: contract.id, ...details },
    });

  try {
    const recipients = parseEmailList(appConfig.contractApprovalEmails);
    if (recipients.length === 0) return;
    if (!getOptionalEnv("MAILGUN_API_KEY") || !getOptionalEnv("EMAIL_FROM")) {
      await log(
        "warning",
        "Approval email skipped: Mailgun is not configured in this environment.",
        { to: recipients },
      );
      return;
    }

    const { data, error } = await createServiceRoleSupabaseClient()
      .from("events")
      .select("event_name:ghl_snapshot->>eventName")
      .eq("id", contract.eventId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const eventName = (data as { event_name?: string | null } | null)?.event_name;

    const email = buildContractApprovalEmail({
      contractName: contract.name,
      eventName: eventName?.trim() || "an event",
      submittedBy: contract.submittedBy,
      total:
        contract.total === null
          ? null
          : new Intl.NumberFormat("en-US", {
              style: "currency",
              currency: "USD",
            }).format(contract.total),
      pandadocUrl: contract.pandadocUrl,
      contractsUrl: `${appConfig.portalBaseUrl.replace(/\/$/, "")}/admin/events/${contract.eventId}/contracts`,
    });

    // One each, so a bad address doesn't stop the others.
    const results = await Promise.allSettled(
      recipients.map((to) => sendEmail({ to, ...email })),
    );
    const failed = results.flatMap((result, index) =>
      result.status === "rejected"
        ? [{ to: recipients[index], error: String(result.reason) }]
        : [],
    );
    const sentTo = recipients.filter((to) => !failed.some((item) => item.to === to));
    if (sentTo.length > 0) {
      await log("success", "Emailed managers that a contract needs approval.", {
        to: sentTo,
        subject: email.subject,
      });
    }
    if (failed.length > 0) {
      await log("error", "Failed emailing a manager that a contract needs approval.", {
        failed,
      });
    }
  } catch (error) {
    await log("error", "Failed emailing managers that a contract needs approval.", {
      error: error instanceof Error ? error.message : String(error),
    }).catch(() => undefined);
  }
}
