import {
  parseSignedContractSteps,
  toNumber,
  type ContractStatus,
  type ManualPaymentKind,
  type SignedContractStep,
} from "@/lib/contracts/shared";
import type { ProposalLinks } from "@/lib/contracts/proposal-links";
import type { PandaDocDocumentDetails } from "@/lib/pandadoc/documents";
import type { Database } from "@/types/database";

// The decisions behind the contract money path: how a PandaDoc status maps
// onto a contract, what a sync writes, what "Paying by check" / "First
// payment received" change, and how a signed-contract run is recorded.
// src/lib/admin/contracts.ts does the reads, writes and vendor calls around
// them. Pure (types only from Supabase and PandaDoc) so they're tested
// directly: tests/admin/contract-sync-rules.test.mjs.

type ContractRow = Database["public"]["Tables"]["event_contracts"]["Row"];
type ContractUpdate = Database["public"]["Tables"]["event_contracts"]["Update"];

export function mapPandaDocStatus(raw: string): ContractStatus {
  switch (raw) {
    case "document.uploaded":
    case "document.draft":
      return "draft";
    case "document.waiting_approval":
      return "approval";
    // The approval workflow turned it down; the approver's note comes with
    // the details (approval_execution) and is kept on the row.
    case "document.rejected":
      return "rejected";
    case "document.viewed":
      return "viewed";
    // waiting_pay = every recipient signed and PandaDoc is now collecting
    // the payment the template asks for. It counts as signed here (the
    // signature steps run); the rooms wait for document.paid or a
    // coordinator's "Paying by check" (contractPaymentReceived).
    case "document.waiting_pay":
    case "document.completed":
    case "document.paid":
      return "completed";
    case "document.declined":
      return "declined";
    case "document.voided":
      return "voided";
    default:
      // sent, approved, external_review, ...
      return "sent";
  }
}

const FINAL_CONTRACT_STATUSES: ContractStatus[] = ["completed", "declined", "voided"];

// The customer's own PandaDoc link: the contract's recipient, else the
// first recipient PandaDoc issued a link to.
export function pickContractRecipient(
  recipients: PandaDocDocumentDetails["recipients"],
  recipientEmail: string | null,
): PandaDocDocumentDetails["recipients"][number] | undefined {
  const email = recipientEmail?.toLowerCase();
  return (
    recipients.find(
      (candidate) => email && candidate.email?.toLowerCase() === email,
    ) ?? recipients.find((candidate) => candidate.sharedLink)
  );
}

// What one PandaDoc read writes to the contract row (syncContractFromPandaDoc).
export function contractSyncPatch(
  row: Pick<
    ContractRow,
    | "status"
    | "recipient_email"
    | "grand_total"
    | "viewed_at"
    | "completed_at"
    | "sent_at"
  >,
  details: Pick<
    PandaDocDocumentDetails,
    "status" | "recipients" | "grandTotal" | "dateCompleted" | "rejection"
  >,
  now: string,
): ContractUpdate {
  const status = mapPandaDocStatus(details.status);
  // PandaDoc only issues the shared link once the document is sent, and a
  // re-send after an edit can change it.
  const recipient = pickContractRecipient(details.recipients, row.recipient_email);

  const patch: ContractUpdate = {
    pandadoc_status: details.status,
    pandadoc_shared_link: recipient?.sharedLink ?? null,
    grand_total: details.grandTotal ?? toNumber(row.grand_total),
    last_error: null,
  };

  // Don't let a stale "sent" from PandaDoc regress a row that's already
  // further along (e.g. the webhook raced a page-load refresh).
  if (
    !FINAL_CONTRACT_STATUSES.includes(row.status) ||
    FINAL_CONTRACT_STATUSES.includes(status)
  ) {
    patch.status = status;
  }
  if (status === "viewed" && !row.viewed_at) patch.viewed_at = now;
  if (status === "completed" && !row.completed_at) {
    patch.completed_at = details.dateCompleted ?? now;
  }
  if (
    ["approval", "rejected", "sent", "viewed", "completed"].includes(status) &&
    !row.sent_at
  ) {
    patch.sent_at = now;
  }
  // A manager's rejection in PandaDoc's approval step: keep their note for
  // the coordinator and stamp when the portal first saw it. Leaving
  // "rejected" (the contract edited and re-sent, or resubmitted inside
  // PandaDoc) clears all of it — the next rejection starts afresh.
  if (status === "rejected") {
    const rejection = details.rejection;
    patch.review_notes = rejection?.message ?? null;
    patch.rejected_by = rejection?.byName ?? rejection?.byEmail ?? null;
    if (row.status !== "rejected") patch.rejected_at = now;
  } else if (row.status === "rejected") {
    patch.review_notes = null;
    patch.rejected_at = null;
    patch.rejected_by = null;
    patch.rejection_notified_at = null;
  }
  return patch;
}

// One email per rejection: sent until it succeeds, never again after.
export function rejectionEmailDue(
  row: Pick<ContractRow, "status" | "rejected_at" | "rejection_notified_at">,
): boolean {
  return (
    row.status === "rejected" &&
    Boolean(row.rejected_at) &&
    (!row.rejection_notified_at ||
      row.rejection_notified_at < (row.rejected_at as string))
  );
}

// Contracts whose total counts towards the event's Value.
export const VALUE_CONTRACT_STATUSES: ContractStatus[] = [
  "draft",
  "approval",
  "rejected",
  "sent",
  "viewed",
  "completed",
];

// The event's Value: PandaDoc's total where known, else the app subtotal,
// rounded to cents.
export function contractsValueTotal(
  rows: Pick<ContractRow, "subtotal" | "grand_total">[],
): number {
  return (
    Math.round(
      rows.reduce(
        (sum, row) =>
          sum + (toNumber(row.grand_total) ?? toNumber(row.subtotal) ?? 0),
        0,
      ) * 100,
    ) / 100
  );
}

// A changed total (PandaDoc recomputed) or a status leaving/entering the
// counted set moves the event value.
export function contractValueMoved(
  before: Pick<ContractRow, "status" | "grand_total">,
  after: Pick<ContractRow, "status" | "grand_total">,
): boolean {
  return (
    toNumber(after.grand_total) !== toNumber(before.grand_total) ||
    VALUE_CONTRACT_STATUSES.includes(after.status) !==
      VALUE_CONTRACT_STATUSES.includes(before.status)
  );
}

// The proposal links to write to GHL, or null when GHL already has them.
// Only a link the portal put there is cleared: one from before the portal
// made proposals (GHL's own PandaDoc integration) stays until a portal
// proposal replaces it.
export function proposalLinksToWrite(
  computed: ProposalLinks,
  stored: { proposal?: string | null; revisedProposal?: string | null } | undefined,
  portalLinks: ReadonlySet<string>,
): ProposalLinks | null {
  const keepUnlessOurs = (next: string | null, previous: string | null | undefined) =>
    next ?? (previous && !portalLinks.has(previous) ? previous : null);
  const links = {
    proposal: keepUnlessOurs(computed.proposal, stored?.proposal),
    revisedProposal: keepUnlessOurs(computed.revisedProposal, stored?.revisedProposal),
  };
  if (
    (stored?.proposal ?? null) === links.proposal &&
    (stored?.revisedProposal ?? null) === links.revisedProposal
  ) {
    return null;
  }
  return links;
}

// An event whose opportunity was deleted in GHL can never take the links, so
// the first failure records that opportunity's id in the snapshot and later
// syncs stop trying. Pointing the event at another opportunity, or a GHL sync
// that finds this one again (buildSyncedSnapshot), starts them again.
export function opportunityKnownMissing(
  snapshot: unknown,
  opportunityId: string,
): boolean {
  return (
    Boolean(snapshot) &&
    typeof snapshot === "object" &&
    !Array.isArray(snapshot) &&
    (snapshot as Record<string, unknown>).missingOpportunityId === opportunityId
  );
}

// ---- "Paying by check" / "First payment received" ---------------------------

export type ManualPaymentDecision =
  | { ok: false; error: string }
  // patch null: already marked with this kind, nothing to write.
  | { ok: true; patch: ContractUpdate | null };

// A fresh click books whatever rooms are held now and puts the opportunity
// back in Booked, even if both happened before: rooms saved after signing
// come back held, and a saved room or a sent proposal can have moved the
// opportunity off Booked since. (Contracts signed before rooms waited for
// payment were all stamped rooms_booked_at, so clearing it is what lets the
// rooms step run for them.) Switching the kind on a marked contract only
// relabels it.
export function manualPaymentDecision(
  row: Pick<
    ContractRow,
    "status" | "pandadoc_status" | "pay_by_check_at" | "manual_payment_kind"
  >,
  kind: ManualPaymentKind,
  markedBy: string | null,
  now: string,
): ManualPaymentDecision {
  if (row.status !== "completed") {
    return {
      ok: false,
      error:
        kind === "first_payment"
          ? "Only a signed contract can have its first payment marked."
          : "Only a signed contract can be marked as paying by check.",
    };
  }
  if (row.pandadoc_status === "document.paid") {
    return { ok: false, error: "PandaDoc already shows this contract as paid." };
  }
  if (row.pay_by_check_at) {
    return {
      ok: true,
      patch:
        row.manual_payment_kind === kind ? null : { manual_payment_kind: kind },
    };
  }
  return {
    ok: true,
    patch: {
      pay_by_check_at: now,
      pay_by_check_by: markedBy,
      manual_payment_kind: kind,
      rooms_booked_at: null,
    },
  };
}

// Undoing the mark. Rooms stay as they are; unless PandaDoc shows it paid,
// the contract isn't paid any more, so a failed rooms step isn't owed and
// the next payment books whatever is held then. Null when not marked.
export function clearManualPaymentPatch(
  row: Pick<
    ContractRow,
    "pay_by_check_at" | "pandadoc_status" | "signed_actions_pending"
  >,
): ContractUpdate | null {
  if (!row.pay_by_check_at) return null;
  const paidInPandaDoc = row.pandadoc_status === "document.paid";
  return {
    pay_by_check_at: null,
    pay_by_check_by: null,
    manual_payment_kind: null,
    ...(paidInPandaDoc
      ? {}
      : {
          rooms_booked_at: null,
          signed_actions_pending: parseSignedContractSteps(
            row.signed_actions_pending,
          ).filter((step) => step !== "reservations"),
        }),
  };
}

// ---- Signed-contract runs ----------------------------------------------------

export type SignedStepOutcomes = Partial<Record<SignedContractStep, string>>;

// The GHL stage step's outcome: done, skipped (nothing to move — no
// opportunity, GHL not set up) or an error to retry.
export function ghlStageOutcome(
  moved: { ok: true } | { ok: false; skipped: boolean; error: string },
): string {
  if (moved.ok) return "booked";
  return moved.skipped ? `skipped: ${moved.error}` : `error: ${moved.error}`;
}

// What a finished run writes back: the steps still owed, the lease handed
// back, the rooms' booking time and the archived PDF.
export function signedRunResultPatch(
  stillPending: SignedContractStep[],
  outcomes: SignedStepOutcomes,
  archived: { ok: true; bucket: string; path: string } | { ok: false } | null,
  now: string,
): ContractUpdate {
  return {
    signed_actions_pending: stillPending,
    signed_actions_running_until: null,
    ...(outcomes.reservations === "booked" ? { rooms_booked_at: now } : {}),
    ...(archived?.ok
      ? { signed_pdf_bucket: archived.bucket, signed_pdf_path: archived.path }
      : {}),
  };
}

export type SignedRunLog = {
  eventType: "contract_signed" | "contract_paid" | "contract_signed_retry";
  status: "success" | "warning";
  message: string;
};

// How a run is recorded in integration_logs. A run is the signature, the
// first payment (the rooms step's first try), or a retry of steps that
// failed earlier. `row` is the contract as the run found it.
export function describeSignedRun(
  row: Pick<
    ContractRow,
    | "signed_actions_applied_at"
    | "signed_actions_pending"
    | "pay_by_check_at"
    | "pay_by_check_by"
    | "pandadoc_status"
    | "manual_payment_kind"
  >,
  steps: SignedContractStep[],
  outcomes: SignedStepOutcomes,
  stillPending: SignedContractStep[],
): SignedRunLog {
  const firstRun = !row.signed_actions_applied_at;
  const roomsBooked = outcomes.reservations === "booked";
  const paymentRun =
    !firstRun &&
    steps.includes("reservations") &&
    !parseSignedContractSteps(row.signed_actions_pending).includes("reservations");
  const markedBy = row.pay_by_check_by ? ` by ${row.pay_by_check_by}` : "";
  const paidHow =
    row.pay_by_check_at && row.pandadoc_status !== "document.paid"
      ? row.manual_payment_kind === "first_payment"
        ? `first payment of a PandaDoc payment plan marked received${markedBy}`
        : `marked as paying by check${markedBy}`
      : "paid in PandaDoc";

  return {
    eventType: firstRun
      ? "contract_signed"
      : paymentRun
        ? "contract_paid"
        : "contract_signed_retry",
    status: stillPending.length > 0 ? "warning" : "success",
    message: firstRun
      ? stillPending.length > 0
        ? "Contract signed; some follow-up steps failed and will be retried automatically."
        : roomsBooked
          ? `Contract signed and ${paidHow}: rooms booked, GHL opportunity moved to Booked, PDF archived.`
          : "Contract signed: GHL opportunity moved to Booked, PDF archived. Rooms stay held until the first payment."
      : paymentRun
        ? roomsBooked
          ? `Contract ${paidHow}: the event's held rooms are now booked${
              outcomes.ghl_stage && !outcomes.ghl_stage.startsWith("error")
                ? " and the GHL opportunity is in Booked"
                : stillPending.includes("ghl_stage")
                  ? "; moving the GHL opportunity to Booked failed and will be retried"
                  : ""
            }.`
          : `Contract ${paidHow}; booking the event's rooms failed and will be retried automatically.`
        : stillPending.length > 0
          ? "Retried the signed-contract steps that failed earlier; some still need another try."
          : "Signed-contract steps that failed earlier have now finished.",
  };
}
