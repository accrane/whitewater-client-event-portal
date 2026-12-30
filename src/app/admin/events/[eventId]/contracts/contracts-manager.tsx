"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

import { Button, buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ConversationPanel } from "@/components/admin/conversation-panel";
import { ContractReviewNotesButton } from "@/components/admin/contract-review-notes";
import { StatusBadge, type BadgeTone } from "@/components/ui/status-badge";
import type { ContractTemplateOptions } from "@/lib/admin/contracts";
import {
  draftTablesForLayout,
  draftTablesToLineItems,
  fallbackDraftTables,
  type DraftTable,
} from "@/lib/contracts/draft-tables";
import {
  EDITABLE_CONTRACT_STATUSES,
  SIGNED_CONTRACT_STEP_LABELS,
  contractStatusLabels,
  explainContractError,
  groupContractLineItems,
  isCountedLineItem,
  type ContractLineItem,
  type EventContract,
} from "@/lib/contracts/shared";

import {
  createContractAction,
  deleteFailedContractAction,
  loadContractCatalogAction,
  loadContractTemplateLayoutAction,
  refreshContractAction,
  setContractPayingByCheckAction,
  updateContractAction,
} from "./actions";
import { ContractItemsEditor, type CatalogState } from "./contract-items-editor";
import { VENUE_TIME_ZONE } from "@/lib/dates/event-dates";
import { useLocalStorageValue } from "@/lib/use-local-storage";
import { useMediaQuery } from "@/lib/use-media-query";

// Contracts tab body: the event's contract history (newest first) and the
// contract form — name, template, terms, the items (from the PandaDoc
// catalog or typed, grouped by the template's pricing tables), and the
// recipient. Creating one builds and sends the PandaDoc document
// server-side; the client then signs it from their portal. Unsigned
// contracts can be edited in place: same form, prefilled, and the document
// is updated and re-sent. While a form is open the client's conversation sits
// beside it, so the details can be read off their messages.

type ContractsManagerProps = {
  eventId: string;
  eventName: string;
  // Prefilled contract name for a new contract.
  defaultName: string;
  contracts: EventContract[];
  templateOptions: ContractTemplateOptions;
  contacts: { name: string | null; email: string | null };
  // The client's GHL contact, whose conversation shows beside the form.
  ghlContactId: string | null;
  portalLaunched: boolean;
  // Event day line ("Friday, November 20th - 9:45am arrival") offered as the
  // first items group's sub-heading on a new contract.
  defaultSectionTitle: string;
  // One line per event day, suggested in every sub-heading field (create
  // and edit) — how a multi-day contract, or one for a moved event, gets
  // its day lines.
  sectionSuggestions: string[];
};

const statusTones: Record<EventContract["status"], BadgeTone> = {
  draft: "neutral",
  creating: "info",
  approval: "info",
  rejected: "danger",
  sent: "warning",
  viewed: "info",
  completed: "success",
  declined: "danger",
  voided: "neutral",
  error: "danger",
};

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: VENUE_TIME_ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export function ContractsManager({
  eventId,
  eventName,
  defaultName,
  contracts,
  templateOptions,
  contacts,
  ghlContactId,
  portalLaunched,
  defaultSectionTitle,
  sectionSuggestions,
}: ContractsManagerProps) {
  const [showForm, setShowForm] = useState(contracts.length === 0);
  const [editingIds, setEditingIds] = useState<string[]>([]);
  const formOpen =
    showForm || contracts.some((contract) => editingIds.includes(contract.id));

  // On a wide screen the conversation comes with an open form unless this
  // person hid it last time; with no form open it is shown on request. On a
  // narrower one it would cover the form, so it only ever opens on request.
  const wide = useMediaQuery("(min-width: 80rem)");
  const [besideForm, setBesideForm] = useLocalStorageValue(
    "admin-contract-conversation",
    "shown",
  );
  const [requested, setRequested] = useState(false);
  const conversationVisible =
    Boolean(ghlContactId) &&
    (requested || (wide && formOpen && besideForm !== "hidden"));
  const [engaged, setEngaged] = useState(false);
  // Loaded the first time it shows, then kept so a drafted reply isn't lost.
  const [conversationMounted, setConversationMounted] = useState(false);
  if (conversationVisible && !conversationMounted) setConversationMounted(true);

  const showConversation = () => {
    setEngaged(true);
    if (wide && formOpen) setBesideForm("shown");
    else setRequested(true);
  };
  const hideConversation = useCallback(() => {
    setRequested(false);
    if (wide && formOpen) setBesideForm("hidden");
  }, [wide, formOpen, setBesideForm]);

  return (
    <div
      className={
        conversationVisible && wide
          ? "grid grid-cols-[minmax(0,3fr)_minmax(24rem,2fr)] items-start gap-6"
          : undefined
      }
    >
    <div className="min-w-0 space-y-6">
      {!portalLaunched ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The client portal isn&apos;t launched yet. Contracts can be created
          now, but the client can only sign once the portal is live (or if you
          tick &ldquo;also email from PandaDoc&rdquo;).
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-950">
          Contracts{contracts.length ? ` (${contracts.length})` : ""}
        </h2>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            aria-pressed={conversationVisible}
            className={buttonClasses("secondary", "sm")}
            disabled={!ghlContactId}
            onClick={conversationVisible ? hideConversation : showConversation}
            title={ghlContactId ? undefined : "No GHL contact linked"}
            type="button"
          >
            {conversationVisible ? "Hide conversation" : "Show conversation"}
          </button>
          {!showForm ? (
            <Button onClick={() => setShowForm(true)} size="sm">
              New contract
            </Button>
          ) : null}
        </div>
      </div>

      {showForm ? (
        <ContractForm
          contacts={contacts}
          defaultName={defaultName}
          defaultSectionTitle={defaultSectionTitle}
          eventId={eventId}
          eventName={eventName}
          onDone={() => setShowForm(false)}
          sectionSuggestions={sectionSuggestions}
          templateOptions={templateOptions}
        />
      ) : null}

      {contracts.length === 0 && !showForm ? (
        <EmptyState
          action={
            <Button onClick={() => setShowForm(true)} size="sm">
              New contract
            </Button>
          }
          description="Create the first contract for this event. Add the items and prices it covers, and the client signs it from their portal."
          title="No contracts yet"
        />
      ) : (
        <ul className="space-y-4">
          {contracts.map((contract) => (
            <ContractCard
              contract={contract}
              editing={editingIds.includes(contract.id)}
              eventId={eventId}
              key={contract.id}
              onEditingChange={(editing) =>
                setEditingIds((current) =>
                  editing
                    ? [...current, contract.id]
                    : current.filter((id) => id !== contract.id),
                )
              }
              sectionSuggestions={sectionSuggestions}
            />
          ))}
        </ul>
      )}
    </div>
    {conversationMounted && ghlContactId ? (
      <ConversationPanel
        contactId={ghlContactId}
        contactName={contacts.name}
        engaged={engaged}
        eventId={eventId}
        onClose={hideConversation}
        onEngage={() => setEngaged(true)}
        visible={conversationVisible}
        wide={wide}
      />
    ) : null}
    </div>
  );
}

function ContractCard({
  contract,
  editing,
  eventId,
  onEditingChange,
  sectionSuggestions,
}: {
  contract: EventContract;
  editing: boolean;
  eventId: string;
  onEditingChange: (editing: boolean) => void;
  sectionSuggestions: string[];
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const removable =
    ["draft", "creating", "error"].includes(contract.status) &&
    !contract.pandadocDocumentId;
  const editable =
    EDITABLE_CONTRACT_STATUSES.includes(contract.status) &&
    Boolean(contract.pandadocDocumentId);

  if (editing) {
    return (
      <li>
        <ContractForm
          contract={contract}
          eventId={eventId}
          onDone={() => onEditingChange(false)}
          sectionSuggestions={sectionSuggestions}
        />
      </li>
    );
  }

  return (
    <li className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-slate-950">
              {contract.name}
            </h3>
            <StatusBadge tone={statusTones[contract.status]}>
              {contractStatusLabels[contract.status]}
            </StatusBadge>
            {contract.status === "rejected" ? (
              <ContractReviewNotesButton
                notes={contract.reviewNotes}
                rejectedAt={contract.rejectedAt}
                rejectedBy={contract.rejectedBy}
              />
            ) : null}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {contract.recipientName || contract.recipientEmail
              ? `To ${contract.recipientName ?? ""}${
                  contract.recipientEmail ? ` <${contract.recipientEmail}>` : ""
                } · `
              : ""}
            Created {formatDateTime(contract.createdAt)}
            {contract.createdBy ? ` by ${contract.createdBy}` : ""}
            {contract.revisedAt
              ? ` · Revised ${formatDateTime(contract.revisedAt)}${
                  contract.revisedBy ? ` by ${contract.revisedBy}` : ""
                } (revision ${contract.revision})`
              : ""}
          </p>
        </div>
        <p className="text-right">
          <span className="block text-lg font-semibold text-slate-950">
            {currency.format(contract.grandTotal ?? contract.subtotal)}
          </span>
          <span className="block type-label text-slate-500">
            {contract.grandTotal !== null ? "PandaDoc total" : "Subtotal"}
          </span>
        </p>
      </div>

      <dl className="mt-3 grid gap-x-6 gap-y-1 text-xs text-slate-600 sm:grid-cols-3">
        <div>
          <dt className="font-semibold text-slate-500">Sent</dt>
          <dd>{formatDateTime(contract.sentAt)}</dd>
        </div>
        <div>
          <dt className="font-semibold text-slate-500">Viewed</dt>
          <dd>{formatDateTime(contract.viewedAt)}</dd>
        </div>
        <div>
          <dt className="font-semibold text-slate-500">Signed</dt>
          <dd>{formatDateTime(contract.completedAt)}</dd>
        </div>
      </dl>

      {contract.lastError ? (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {explainContractError(contract.lastError)}
        </p>
      ) : null}
      {error ? (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </p>
      ) : null}

      {contract.status === "rejected" ? (
        <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
          <p className="font-semibold">
            Rejected in PandaDoc&apos;s approval step
            {contract.rejectedBy ? ` by ${contract.rejectedBy}` : ""}
            {contract.rejectedAt ? ` on ${formatDateTime(contract.rejectedAt)}` : ""}.
          </p>
          <p className="mt-1 whitespace-pre-wrap">
            {contract.reviewNotes?.trim() || "No notes were added with the rejection."}
          </p>
          <p className="mt-1">
            Edit the contract and re-send it; it goes back through approval
            before the client can sign.
          </p>
        </div>
      ) : null}

      {contract.status === "approval" ? (
        <p className="mt-3 rounded-lg border border-sky-200 bg-sky-100 px-3 py-2 text-xs text-sky-900">
          This template has an approval workflow in PandaDoc. Once it&apos;s
          approved there, the app sends it to the client on the next refresh and
          the portal offers signing.
        </p>
      ) : null}

      {contract.status === "completed" &&
      contract.signedActionsPending.length > 0 ? (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <p>Signed {formatDateTime(contract.completedAt)}. Still to do:</p>
          <ul className="mt-1 list-disc pl-5">
            {contract.signedActionsPending.map((step) => (
              <li key={step}>{SIGNED_CONTRACT_STEP_LABELS[step]}</li>
            ))}
          </ul>
          <p className="mt-1">
            The portal retries these a few times on its own; Refresh status
            tries again now. Details are in the integration logs.
          </p>
        </div>
      ) : contract.status === "completed" && contract.signedActionsAppliedAt ? (
        <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          Signed {formatDateTime(contract.completedAt)}. The GHL opportunity
          moved to Booked. Details are in the integration logs.
        </p>
      ) : null}

      {contract.status === "completed" ? (
        <ContractPayment contract={contract} eventId={eventId} />
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {editable ? (
          <button
            className={buttonClasses("secondary", "sm")}
            disabled={pending}
            onClick={() => {
              setError(null);
              onEditingChange(true);
            }}
            type="button"
          >
            Edit
          </button>
        ) : null}
        {contract.lineItems.length > 0 || contract.description ? (
          <button
            className={buttonClasses("ghost", "sm")}
            onClick={() => setExpanded((value) => !value)}
            type="button"
          >
            {expanded ? "Hide details" : "Show details"}
          </button>
        ) : null}
        {contract.pandadocUrl ? (
          <a
            className={buttonClasses("secondary", "sm")}
            href={contract.pandadocUrl}
            rel="noreferrer"
            target="_blank"
          >
            Open in PandaDoc
          </a>
        ) : null}
        {contract.signedPdfUrl ? (
          <a
            className={buttonClasses("secondary", "sm")}
            href={contract.signedPdfUrl}
            rel="noreferrer"
            target="_blank"
          >
            Signed PDF
          </a>
        ) : null}
        {contract.pandadocDocumentId &&
        (!["completed", "declined", "voided"].includes(contract.status) ||
          contract.pandadocStatus === "document.waiting_pay") ? (
          <button
            className={buttonClasses("secondary", "sm")}
            disabled={pending}
            onClick={() => {
              setError(null);
              startTransition(async () => {
                try {
                  await refreshContractAction(eventId, contract.id);
                } catch (refreshError) {
                  setError(
                    refreshError instanceof Error
                      ? refreshError.message
                      : "Unable to refresh the contract.",
                  );
                }
              });
            }}
            type="button"
          >
            {pending ? "Refreshing…" : "Refresh status"}
          </button>
        ) : null}
        {removable ? (
          <button
            className={buttonClasses("ghost", "sm")}
            disabled={pending}
            onClick={() => {
              if (!window.confirm("Remove this failed contract?")) return;
              setError(null);
              startTransition(async () => {
                const result = await deleteFailedContractAction(
                  eventId,
                  contract.id,
                );
                if (!result.ok) setError(explainContractError(result.error));
              });
            }}
            type="button"
          >
            Remove
          </button>
        ) : null}
      </div>

      {expanded ? (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          {contract.description ? (
            <div>
              <p className="type-label text-slate-500">Description / terms</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-700">
                {contract.description}
              </p>
            </div>
          ) : null}
          {contract.lineItems.length > 0 ? (
            <LineItemsTable
              items={contract.lineItems}
              subtotal={contract.subtotal}
            />
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

// Where a signed contract stands on payment, which is what books the rooms:
// paid in PandaDoc, marked "Paying by check" or "First payment received" (a
// PandaDoc payment plan, which PandaDoc only reports once fully paid), or
// still waiting — with the switches for both.
function ContractPayment({
  contract,
  eventId,
}: {
  contract: EventContract;
  eventId: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const setPayingByCheck = (
    payingByCheck: boolean,
    kind: "check" | "first_payment" = "check",
  ) => {
    setError(null);
    startTransition(async () => {
      const result = await setContractPayingByCheckAction(
        eventId,
        contract.id,
        payingByCheck,
        kind,
      );
      if (!result.ok) setError(explainContractError(result.error));
    });
  };

  const roomsText = contract.roomsBookedAt
    ? `The event's rooms were booked ${formatDateTime(contract.roomsBookedAt)}.`
    : "The event's rooms haven't been booked yet; the portal keeps trying.";
  const errorLine = error ? <p className="mt-1 text-red-700">{error}</p> : null;

  if (contract.pandadocStatus === "document.paid") {
    return (
      <p className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
        Paid in PandaDoc. {roomsText}
      </p>
    );
  }

  if (contract.payByCheckAt && contract.manualPaymentKind === "first_payment") {
    return (
      <div className="mt-3 rounded-lg border border-sky-200 bg-sky-100 px-3 py-2 text-xs text-sky-900">
        <p>
          First payment received (PandaDoc payment plan) — marked{" "}
          {formatDateTime(contract.payByCheckAt)}
          {contract.payByCheckBy ? ` by ${contract.payByCheckBy}` : ""}.{" "}
          {roomsText} PandaDoc shows the contract as paid once the last
          installment is in.
        </p>
        <button
          className="mt-1 font-semibold underline-offset-2 hover:underline disabled:opacity-50"
          disabled={pending}
          onClick={() => setPayingByCheck(false)}
          type="button"
        >
          {pending ? "Saving…" : "Undo first payment"}
        </button>
        {errorLine}
      </div>
    );
  }

  if (contract.payByCheckAt) {
    return (
      <div className="mt-3 rounded-lg border border-sky-200 bg-sky-100 px-3 py-2 text-xs text-sky-900">
        <p>
          Paying by check — marked {formatDateTime(contract.payByCheckAt)}
          {contract.payByCheckBy ? ` by ${contract.payByCheckBy}` : ""}.{" "}
          {roomsText} When the check arrives, mark the document paid in
          PandaDoc.
        </p>
        <button
          className="mt-1 font-semibold underline-offset-2 hover:underline disabled:opacity-50"
          disabled={pending}
          onClick={() => setPayingByCheck(false)}
          type="button"
        >
          {pending ? "Saving…" : "Not paying by check"}
        </button>
        {errorLine}
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      <p>
        {contract.pandadocStatus === "document.waiting_pay"
          ? "Waiting on the first payment, which PandaDoc collects on the step after signing."
          : "PandaDoc isn't collecting a payment on this contract."}{" "}
        {contract.roomsBookedAt
          ? "Its rooms were booked when it was signed."
          : "The event's rooms stay held until it's paid."}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          className={buttonClasses("secondary", "sm")}
          disabled={pending}
          onClick={() => setPayingByCheck(true)}
          type="button"
        >
          {pending ? "Saving…" : "Paying by check"}
        </button>
        <span>
          {contract.roomsBookedAt
            ? "Records that the client pays outside PandaDoc."
            : "The client pays outside PandaDoc: books the event's held rooms now."}
        </span>
      </div>
      {contract.pandadocStatus === "document.waiting_pay" ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <button
            className={buttonClasses("secondary", "sm")}
            disabled={pending}
            onClick={() => setPayingByCheck(true, "first_payment")}
            type="button"
          >
            {pending ? "Saving…" : "First payment received"}
          </button>
          <span>
            On a PandaDoc payment plan and the first installment is paid
            {contract.roomsBookedAt ? "." : ": books the event's held rooms now."}{" "}
            PandaDoc only shows it paid after the last installment.
          </span>
        </div>
      ) : null}
      {errorLine}
    </div>
  );
}

function LineItemsTable({
  items,
  subtotal,
}: {
  items: ContractLineItem[];
  subtotal: number;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left type-label text-slate-500">
            <th className="py-1 pr-3 font-semibold">Item</th>
            <th className="py-1 pr-3 font-semibold text-right">Qty</th>
            <th className="py-1 pr-3 font-semibold text-right">Unit price</th>
            <th className="py-1 font-semibold text-right">Total</th>
          </tr>
        </thead>
        {groupContractLineItems(items.filter(isCountedLineItem)).map(
          (group, groupIndex) => (
            <tbody
              className="divide-y divide-slate-100"
              key={`${group.table ?? "items"}-${groupIndex}`}
            >
              {group.heading ? (
                <tr>
                  <th
                    className="pt-3 pb-1 text-left text-xs font-semibold text-slate-700"
                    colSpan={4}
                    scope="colgroup"
                  >
                    {group.heading}
                  </th>
                </tr>
              ) : null}
              {group.sections.map((section, sectionIndex) => [
                section.title ? (
                  <tr key={`title-${sectionIndex}`}>
                    <td
                      className="py-1 text-xs font-medium text-slate-500"
                      colSpan={4}
                    >
                      {section.title}
                    </td>
                  </tr>
                ) : null,
                ...section.items.map((item, index) => (
                  <tr key={`${sectionIndex}-${item.name}-${index}`}>
                    <td className="py-2 pr-3">
                      <span className="font-medium text-slate-800">
                        {item.optional ? "✓ " : ""}
                        {item.name}
                      </span>
                      {item.description ? (
                        <span className="block text-xs text-slate-500">
                          {item.description}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 text-right text-slate-700">
                      {item.optional ? "" : item.quantity}
                    </td>
                    <td className="py-2 pr-3 text-right text-slate-700">
                      {item.optional && item.unitPrice === 0
                        ? ""
                        : currency.format(item.unitPrice)}
                    </td>
                    <td className="py-2 text-right font-medium text-slate-800">
                      {item.optional && item.unitPrice === 0
                        ? ""
                        : currency.format(item.quantity * item.unitPrice)}
                    </td>
                  </tr>
                )),
              ])}
            </tbody>
          ),
        )}
        <tfoot>
          <tr>
            <td
              className="pt-2 text-right type-label text-slate-500"
              colSpan={3}
            >
              Subtotal
            </td>
            <td className="pt-2 text-right font-semibold text-slate-950">
              {currency.format(subtotal)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

type ContractFormProps = {
  eventId: string;
  onDone: () => void;
  sectionSuggestions: string[];
} & (
  | {
      // Create: template picker and recipient are editable.
      contract?: undefined;
      eventName: string;
      defaultName: string;
      templateOptions: ContractTemplateOptions;
      contacts: { name: string | null; email: string | null };
      defaultSectionTitle: string;
    }
  | {
      // Edit: prefilled from the contract; template and recipient are fixed
      // because the PandaDoc document already exists for that recipient.
      contract: EventContract;
      eventName?: undefined;
      defaultName?: undefined;
      templateOptions?: undefined;
      contacts?: undefined;
      defaultSectionTitle?: undefined;
    }
);

function ContractForm(props: ContractFormProps) {
  const { eventId, onDone } = props;
  const editing = props.contract !== undefined;
  const templateOptions = props.templateOptions;

  const [name, setName] = useState(
    editing ? props.contract.name : props.defaultName,
  );
  // The configured default only counts if PandaDoc actually lists it;
  // otherwise the first template is selected so the picker never shows a
  // name the form isn't holding.
  const [templateId, setTemplateId] = useState(() => {
    if (editing) return props.contract.pandadocTemplateId ?? "";
    const list = templateOptions?.templates ?? [];
    const preferred = templateOptions?.defaultTemplateId;
    if (preferred && list.some((template) => template.id === preferred)) {
      return preferred;
    }
    return list[0]?.id ?? preferred ?? "";
  });
  const [description, setDescription] = useState(
    editing ? (props.contract.description ?? "") : "",
  );
  const savedItems = editing ? props.contract.lineItems : undefined;
  const defaultSectionTitle = props.defaultSectionTitle;
  // Until the template's tables arrive the items sit in one plain group.
  const [tables, setTables] = useState<DraftTable[]>(() =>
    fallbackDraftTables(savedItems ?? []),
  );
  const [layoutStatus, setLayoutStatus] = useState<{
    loading: boolean;
    error: string | null;
  }>({ loading: Boolean(templateId), error: null });
  const [catalog, setCatalog] = useState<CatalogState>({ status: "loading" });
  const [recipientName, setRecipientName] = useState(
    editing
      ? (props.contract.recipientName ?? "")
      : (props.contacts.name ?? ""),
  );
  const [recipientEmail, setRecipientEmail] = useState(
    editing
      ? (props.contract.recipientEmail ?? "")
      : (props.contacts.email ?? ""),
  );
  const [notifyByEmail, setNotifyByEmail] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // The template's pricing tables shape the items section; re-read whenever
  // another template is picked.
  useEffect(() => {
    if (!templateId) return;
    let cancelled = false;
    loadContractTemplateLayoutAction(templateId)
      .then((outcome) => {
        if (cancelled) return;
        if (outcome.ok) {
          setTables((previous) =>
            draftTablesForLayout(outcome.layout, {
              saved: savedItems,
              previous,
              defaultSectionTitle,
            }),
          );
          setLayoutStatus({ loading: false, error: null });
        } else {
          setLayoutStatus({ loading: false, error: outcome.error });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLayoutStatus({ loading: false, error: "PandaDoc didn't respond" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [templateId, savedItems, defaultSectionTitle]);

  useEffect(() => {
    let cancelled = false;
    loadContractCatalogAction()
      .then((outcome) => {
        if (cancelled) return;
        setCatalog(
          outcome.ok
            ? { status: "ready", items: outcome.items }
            : { status: "error", error: outcome.error },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setCatalog({ status: "error", error: "PandaDoc didn't respond" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const changeTemplate = (id: string) => {
    setTemplateId(id);
    setLayoutStatus({ loading: Boolean(id), error: null });
  };

  const inputClass =
    "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800";
  const readOnlyClass =
    "w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600";

  const submit = () => {
    setError(null);
    startTransition(async () => {
      const outcome = editing
        ? await updateContractAction(eventId, props.contract.id, {
            name,
            description,
            notifyByEmail,
            lineItems: draftTablesToLineItems(tables),
          })
        : await createContractAction(eventId, {
            name,
            description,
            templateId,
            recipientName,
            recipientEmail,
            notifyByEmail,
            lineItems: draftTablesToLineItems(tables),
            templateTablesShown: tables.some((table) => table.name),
          });
      if (outcome.ok) {
        onDone();
      } else {
        setError(explainContractError(outcome.error));
      }
    });
  };

  return (
    <form
      className="@container space-y-5 rounded-xl border border-slate-200 bg-white p-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-slate-950">
            {editing ? `Edit ${props.contract.name}` : "New contract"}
          </h3>
          <p className="mt-1 text-sm text-slate-600">
            {editing
              ? "Updates the same PandaDoc document and re-sends it. Anything the client already filled in stays; signature fields are cleared and their earlier signing link stops working."
              : "Builds the document in PandaDoc from the chosen template, with these items in its pricing tables and the description as its terms."}
          </p>
        </div>
        <button
          className={buttonClasses("ghost", "sm")}
          onClick={onDone}
          type="button"
        >
          Cancel
        </button>
      </div>

      {templateOptions?.error ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {templateOptions.error}
        </p>
      ) : null}

      <div className="grid gap-4 @lg:grid-cols-2">
        <label className="block text-sm">
          <span className="font-semibold text-slate-700">Contract name</span>
          <input
            className={`mt-1 ${inputClass}`}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Event Contract, Order change, 50% deposit"
            required
            value={name}
          />
        </label>
        <label className="block text-sm">
          <span className="font-semibold text-slate-700">
            PandaDoc template
          </span>
          {editing ? (
            <input
              className={`mt-1 ${readOnlyClass}`}
              readOnly
              value={templateId || "—"}
            />
          ) : templateOptions && templateOptions.templates.length > 0 ? (
            <select
              className={`mt-1 ${inputClass}`}
              onChange={(event) => changeTemplate(event.target.value)}
              value={templateId}
            >
              {templateOptions.templates.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
          ) : (
            <input
              className={`mt-1 ${inputClass}`}
              onChange={(event) => changeTemplate(event.target.value)}
              placeholder="Template id (or set PANDADOC_TEMPLATE_ID)"
              value={templateId}
            />
          )}
          {editing ? (
            <span className="mt-1 block text-xs text-slate-500">
              The template can&apos;t change once the document exists.
            </span>
          ) : null}
        </label>
      </div>

      <label className="block text-sm">
        <span className="font-semibold text-slate-700">
          Description / terms
        </span>
        <textarea
          className={`mt-1 min-h-24 ${inputClass}`}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Anything specific to this contract: deposit terms, what changed from the last order, cancellation notes…"
          value={description}
        />
        <span className="mt-1 block text-xs text-slate-500">
          Appears wherever the template uses the [contract.description] token.
        </span>
      </label>

      <ContractItemsEditor
        catalog={catalog}
        layoutError={layoutStatus.error}
        loadingLayout={layoutStatus.loading}
        onChange={setTables}
        sectionSuggestions={props.sectionSuggestions}
        tables={tables}
      />

      <div className="grid gap-4 @lg:grid-cols-2">
        <label className="block text-sm">
          <span className="font-semibold text-slate-700">Recipient name</span>
          <input
            className={`mt-1 ${editing ? readOnlyClass : inputClass}`}
            onChange={(event) => setRecipientName(event.target.value)}
            readOnly={editing}
            value={recipientName}
          />
        </label>
        <label className="block text-sm">
          <span className="font-semibold text-slate-700">Recipient email</span>
          <input
            className={`mt-1 ${editing ? readOnlyClass : inputClass}`}
            onChange={(event) => setRecipientEmail(event.target.value)}
            readOnly={editing}
            required
            type="email"
            value={recipientEmail}
          />
          <span className="mt-1 block text-xs text-slate-500">
            {editing
              ? "To send to someone else, create a new contract."
              : "Prefilled from the event\u2019s GHL contact."}
          </span>
        </label>
      </div>

      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input
          checked={notifyByEmail}
          className="mt-1 h-4 w-4 rounded border-slate-300"
          onChange={(event) => setNotifyByEmail(event.target.checked)}
          type="checkbox"
        />
        <span>
          {editing
            ? "Also email the updated contract from PandaDoc."
            : "Also email the signing invite from PandaDoc."}{" "}
          <span className="text-slate-500">
            Off by default: the client signs from the portal, so share the
            portal link (or a conversations message) instead.
          </span>
        </span>
      </label>

      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      ) : null}

      <div className="flex justify-end gap-2">
        <Button
          disabled={
            pending ||
            layoutStatus.loading ||
            !name.trim() ||
            !recipientEmail.trim()
          }
          type="submit"
        >
          {pending
            ? editing
              ? "Updating in PandaDoc…"
              : "Creating in PandaDoc…"
            : editing
              ? "Save and re-send"
              : "Create and send contract"}
        </Button>
      </div>
    </form>
  );
}
