import type { Database, Json } from "@/types/database";

// Pure contract types and helpers shared by server code and client
// components (the Contracts tab form, the portal signer). No Supabase or
// PandaDoc imports here — src/lib/admin/contracts.ts holds the server side.

export type ContractStatus =
  Database["public"]["Enums"]["event_contract_status"];

export type ContractLineItem = {
  name: string;
  description: string;
  quantity: number;
  unitPrice: number;
  // Which of the template's pricing tables the row goes in (PandaDoc's
  // internal table name) and that table's visible heading. Templates keep
  // one table per tax treatment — the Food & Beverage table adds the service
  // fee and tax — so the table decides how a row is taxed. Unset on
  // contracts made before rows were grouped; those go in the first priced
  // table.
  table?: string | null;
  tableHeading?: string | null;
  // Sub-heading the row sits under inside its table, e.g. the event day
  // ("Friday, November 20th - 9:45am arrival"). PandaDoc can't retitle a
  // table through the API, so the date line lives here.
  section?: string | null;
  // Set when the row came from the PandaDoc product catalog. PandaDoc owns
  // catalog names and prices; the server re-reads them on every save.
  catalogItemId?: string | null;
  sku?: string | null;
  // Checkbox rows ("Choose one of the options below"): every option is sent
  // and `selected` is the tick. Unticked options never count toward totals.
  optional?: boolean;
  selected?: boolean;
};

// An unticked option is on the document but isn't part of the order.
export function isCountedLineItem(item: ContractLineItem): boolean {
  return !item.optional || Boolean(item.selected);
}

// One product from the PandaDoc catalog, as the contract form lists it.
export type ContractCatalogItem = {
  id: string;
  name: string;
  description: string;
  price: number;
  sku: string | null;
  category: string;
};

// A pricing table as the chosen template defines it. `priced` is false for
// menu-style tables that hide Price/QTY (the checkbox lists). `rows` are
// the template's own rows: options for a menu table, starter rows otherwise.
export type ContractTemplateTable = {
  name: string;
  heading: string;
  priced: boolean;
  rows: ContractLineItem[];
};

export type ContractTemplateLayout = {
  templateId: string;
  templateName: string;
  tables: ContractTemplateTable[];
};

// Catering categories are numbered ("3. Buffets") or named for food/drinks.
export function isFoodCatalogCategory(category: string): boolean {
  return /^\d+\.\s|catering|drinks/i.test(category);
}

export function isFoodTableHeading(heading: string): boolean {
  return /food|beverage|catering/i.test(heading);
}

export type EventContract = {
  id: string;
  eventId: string;
  name: string;
  description: string | null;
  lineItems: ContractLineItem[];
  subtotal: number;
  status: ContractStatus;
  pandadocDocumentId: string | null;
  pandadocTemplateId: string | null;
  pandadocStatus: string | null;
  pandadocUrl: string | null;
  /** The customer's public PandaDoc link (no login); null until sent. */
  customerViewUrl: string | null;
  recipientName: string | null;
  recipientEmail: string | null;
  grandTotal: number | null;
  sentAt: string | null;
  viewedAt: string | null;
  completedAt: string | null;
  signedActionsAppliedAt: string | null;
  // Signed-contract steps that failed and are waiting to be retried.
  signedActionsPending: SignedContractStep[];
  // A coordinator marked it "Paying by check": the client pays outside
  // PandaDoc, which counts as the payment that books the rooms.
  payByCheckAt: string | null;
  payByCheckBy: string | null;
  // How payByCheckAt was marked: "check" (paid outside PandaDoc) or
  // "first_payment" (first installment of a PandaDoc payment plan, which
  // PandaDoc itself doesn't report).
  manualPaymentKind: ManualPaymentKind | null;
  // When this contract's payment (or check) booked the event's rooms.
  roomsBookedAt: string | null;
  // Short-lived download link for the archived signed PDF (admin only).
  signedPdfUrl: string | null;
  lastError: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  // 1 for the original send; +1 each time it is edited and re-sent.
  revision: number;
  revisedAt: string | null;
  revisedBy: string | null;
  // Set while a manager's PandaDoc approval rejection stands: their note
  // (may be empty — the note is optional in PandaDoc), who, and when the
  // portal first saw it. Cleared when the contract is edited and re-sent.
  reviewNotes: string | null;
  rejectedAt: string | null;
  rejectedBy: string | null;
};

// Statuses where PandaDoc can still change its mind; others are final.
// "rejected" stays open so a resubmit made inside PandaDoc is picked up.
export const OPEN_CONTRACT_STATUSES: ContractStatus[] = [
  "approval",
  "rejected",
  "sent",
  "viewed",
];

// Statuses where the client can sign right now. "approval" is open but not
// signable: the template's approval workflow is holding it in PandaDoc.
export const SIGNABLE_CONTRACT_STATUSES: ContractStatus[] = ["sent", "viewed"];

// What a signed contract sets in motion (applySignedContractActions). The
// signature runs every step but "reservations": rooms wait for the
// contract's first payment (contractPaymentReceived). A step that fails is
// kept on the contract row and retried on its own until it succeeds; the
// Contracts tab lists what's left as "Still to do".
export type SignedContractStep =
  | "reservations"
  | "ghl_stage"
  | "follow_ups"
  | "signed_pdf";

export const SIGNED_CONTRACT_STEPS: SignedContractStep[] = [
  "reservations",
  "ghl_stage",
  "follow_ups",
  "signed_pdf",
];

export const SIGNED_CONTRACT_STEP_LABELS: Record<SignedContractStep, string> = {
  reservations: "Mark the event's rooms as booked",
  ghl_stage: "Move the GHL opportunity to Booked",
  follow_ups: "Resume the contact's paused follow-ups",
  signed_pdf: "Save a copy of the signed PDF",
};

// Known steps only, in their usual order (the column is a free text[]).
export function parseSignedContractSteps(value: unknown): SignedContractStep[] {
  if (!Array.isArray(value)) return [];
  return SIGNED_CONTRACT_STEPS.filter((step) => value.includes(step));
}

// A contract's first payment: PandaDoc reports it paid (the client paid on
// the step after signing, or someone marked it paid in PandaDoc), or a
// coordinator marked it "Paying by check" or "First payment received" (a
// PandaDoc payment plan stays waiting_pay until the last installment). A
// signature alone isn't one.
export function contractPaymentReceived(contract: {
  pandadocStatus: string | null;
  payByCheckAt: string | null;
}): boolean {
  return contract.pandadocStatus === "document.paid" || Boolean(contract.payByCheckAt);
}

export type ManualPaymentKind = "check" | "first_payment";

export function parseManualPaymentKind(value: string | null | undefined): ManualPaymentKind | null {
  return value === "check" || value === "first_payment" ? value : null;
}

// Short payment note for a signed contract in lists ("Signed · Paid").
// Null before signing.
export function contractPaymentLabel(contract: {
  status: ContractStatus;
  pandadocStatus: string | null;
  payByCheckAt: string | null;
  manualPaymentKind?: ManualPaymentKind | null;
}): string | null {
  if (contract.status !== "completed") return null;
  if (contract.pandadocStatus === "document.paid") return "Paid";
  if (contract.payByCheckAt) {
    return contract.manualPaymentKind === "first_payment"
      ? "First payment received"
      : "Paying by check";
  }
  if (contract.pandadocStatus === "document.waiting_pay") return "Payment pending";
  return "No PandaDoc payment";
}

// The steps a completed contract still needs. First run: every signature
// step. After that: whatever failed, plus the PDF archive whenever no PDF is
// on file — that also catches contracts signed before the steps were
// tracked, whose failures were never recorded. The rooms step runs once the
// contract is paid and until it has booked them, however it last went.
export function signedContractStepsToRun(contract: {
  signedActionsAppliedAt: string | null;
  signedActionsPending: unknown;
  signedPdfPath: string | null;
  pandadocStatus: string | null;
  payByCheckAt: string | null;
  roomsBookedAt: string | null;
}): SignedContractStep[] {
  const pending = parseSignedContractSteps(contract.signedActionsPending);
  const roomsDue = contractPaymentReceived(contract) && !contract.roomsBookedAt;
  return SIGNED_CONTRACT_STEPS.filter((step) => {
    if (step === "reservations") return roomsDue;
    // Payment also puts the opportunity (back) in Booked: signing moved it
    // there, but a room saved or a proposal sent since can have moved it on.
    if (step === "ghl_stage" && roomsDue) return true;
    if (!contract.signedActionsAppliedAt) return true;
    return (
      pending.includes(step) ||
      (step === "signed_pdf" && !contract.signedPdfPath)
    );
  });
}

// A step outcome starting "error" means it has to run again; anything else
// (done, or "skipped: …" when there was nothing to do) is finished.
export function failedSignedContractSteps(
  outcomes: Partial<Record<SignedContractStep, string>>,
): SignedContractStep[] {
  return SIGNED_CONTRACT_STEPS.filter((step) =>
    outcomes[step]?.startsWith("error"),
  );
}

// Statuses a coordinator can still edit (the PandaDoc document exists and no one
// has signed). "draft" covers a re-send that failed halfway.
export const EDITABLE_CONTRACT_STATUSES: ContractStatus[] = [
  "draft",
  "approval",
  "rejected",
  "sent",
  "viewed",
];

export const contractStatusLabels: Record<ContractStatus, string> = {
  draft: "Draft",
  creating: "Creating in PandaDoc…",
  approval: "Awaiting PandaDoc approval",
  rejected: "Rejected by manager",
  sent: "Awaiting signature",
  viewed: "Viewed by customer",
  completed: "Signed",
  declined: "Declined",
  voided: "Voided",
  error: "Failed",
};

// PandaDoc's sandbox key can only send to members of Whitewater's PandaDoc
// workspace; any client address comes back as a 403 "not allowed to send
// documents outside of your organization". Coordinators saw that as a bare
// "Failed", so it is shown in plain words. Every other error passes through.
export const PANDADOC_TEST_MODE_MESSAGE =
  "PandaDoc is still connected with its test key, which can only send to people inside Whitewater's PandaDoc account. Contracts to client email addresses will send once Whitewater's live PandaDoc key is in place.";

export function explainContractError(error: string): string;
export function explainContractError(error: string | null | undefined): string | null;
export function explainContractError(error: string | null | undefined): string | null {
  if (!error) return null;
  if (/outside (of )?your organi[sz]ation/i.test(error)) return PANDADOC_TEST_MODE_MESSAGE;
  return error;
}

export function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (
    typeof value === "string" &&
    value.trim() &&
    Number.isFinite(Number(value))
  ) {
    return Number(value);
  }
  return null;
}

export function parseContractLineItems(value: Json): ContractLineItem[] {
  if (!Array.isArray(value)) return [];
  const items: ContractLineItem[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const row = raw as Record<string, unknown>;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (!name) continue;
    const text = (value: unknown) =>
      typeof value === "string" && value.trim() ? value.trim() : null;
    const optional = row.optional === true;
    items.push({
      name,
      description: typeof row.description === "string" ? row.description : "",
      quantity: toNumber(row.quantity) ?? 1,
      unitPrice: toNumber(row.unit_price ?? row.unitPrice) ?? 0,
      table: text(row.table),
      tableHeading: text(row.table_heading ?? row.tableHeading),
      section: text(row.section),
      catalogItemId: text(row.catalog_item_id ?? row.catalogItemId),
      sku: text(row.sku),
      optional,
      selected: optional && row.selected === true,
    });
  }
  return items;
}

// "12-31-2026 - Group name - Contact name": the name a new contract starts
// with. Any missing piece is left out so the name never carries a stray
// dash; the date is read from the yyyy-MM-dd string directly so it can't
// shift a day across time zones.
export function defaultContractName(input: {
  eventDate: string | null;
  eventName: string | null;
  contactName: string | null;
}): string {
  const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(input.eventDate ?? "");
  return [
    date ? `${date[2]}-${date[3]}-${date[1]}` : null,
    input.eventName?.trim() || null,
    input.contactName?.trim() || null,
  ]
    .filter((part): part is string => Boolean(part))
    .join(" - ");
}

export function calculateContractSubtotal(items: ContractLineItem[]): number {
  return (
    Math.round(
      items
        .filter(isCountedLineItem)
        .reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) * 100,
    ) / 100
  );
}

// Line items in document order, grouped table → section for display.
export type ContractLineItemGroup = {
  table: string | null;
  heading: string | null;
  sections: { title: string | null; items: ContractLineItem[] }[];
};

export function groupContractLineItems(
  items: ContractLineItem[],
): ContractLineItemGroup[] {
  const groups: ContractLineItemGroup[] = [];
  for (const item of items) {
    const table = item.table ?? null;
    let group = groups.find((candidate) => candidate.table === table);
    if (!group) {
      group = { table, heading: item.tableHeading ?? null, sections: [] };
      groups.push(group);
    }
    const title = item.section ?? null;
    let section = group.sections.find((candidate) => candidate.title === title);
    if (!section) {
      section = { title, items: [] };
      group.sections.push(section);
    }
    section.items.push(item);
  }
  return groups;
}

export type ClientContract = {
  id: string;
  name: string;
  description: string | null;
  lineItems: ContractLineItem[];
  subtotal: number;
  grandTotal: number | null;
  status: ContractStatus;
  sentAt: string | null;
  completedAt: string | null;
  // Set when the coordinator edited and re-sent it after the first send.
  revisedAt: string | null;
  // Signing is offered while PandaDoc is waiting on the client.
  canSign: boolean;
  // Paid in PandaDoc or paying by check, so the rooms are (being) booked.
  paymentReceived: boolean;
};

// The approver's decision on a rejected document, read from PandaDoc's
// approval_execution (document details). A workflow has one or more steps;
// the rejecting step carries reject_user and reject_message (the note the
// approver may add — optional in PandaDoc, so it can be empty). Null when
// no step was rejected. Import-free so it can be tested directly.
export type ContractApprovalRejection = {
  byName: string | null;
  byEmail: string | null;
  message: string | null;
};

export function readApprovalRejection(
  approvalExecution: unknown,
): ContractApprovalRejection | null {
  if (!approvalExecution || typeof approvalExecution !== "object") return null;
  const steps = (approvalExecution as { steps?: unknown }).steps;
  if (!Array.isArray(steps)) return null;
  for (const step of steps) {
    if (!step || typeof step !== "object") continue;
    const user = (step as { reject_user?: unknown }).reject_user;
    if (!user || typeof user !== "object") continue;
    const { first_name, last_name, email } = user as {
      first_name?: unknown;
      last_name?: unknown;
      last_name_?: unknown;
      email?: unknown;
    };
    const text = (value: unknown) =>
      typeof value === "string" && value.trim() ? value.trim() : null;
    const name = [text(first_name), text(last_name)].filter(Boolean).join(" ");
    const message = (step as { reject_message?: unknown }).reject_message;
    return {
      byName: name || null,
      byEmail: text(email),
      message: text(message),
    };
  }
  return null;
}
