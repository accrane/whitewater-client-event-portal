// The client's link to an event's Final Payment document, for the "review and
// pay your remaining balance" snippets. Whitewater bills the balance on its
// own PandaDoc document, made from a template named "Final Payment"; the
// first contract's link isn't a substitute, since it asks for the deposit.
//
// Import-free so the rules are testable directly.

export type FinalPaymentContract = {
  templateId: string | null;
  status: string;
  // PandaDoc's own status; "document.paid" once the money is in.
  pandadocStatus: string | null;
  // Marked as paid outside PandaDoc in full ("check").
  paidByCheck: boolean;
  createdAt: string;
  // PandaDoc's Customer View link; only issued once the document is sent.
  sharedLink: string | null;
};

// "Final Payment", "Whitewater Santee Final Payment".
export function isFinalPaymentTemplate(name: string): boolean {
  return /final\s+payment/i.test(name);
}

const LIVE_STATUSES = new Set(["sent", "viewed", "completed"]);

// `balance` is where the client can still pay: the newest open Final Payment
// document. `invoice` is the newest one paid or not, as a paid document still
// shows what was billed.
export function finalPaymentLinksFor(
  contracts: readonly FinalPaymentContract[],
  finalTemplateIds: ReadonlySet<string>,
): { balance: string | null; invoice: string | null } {
  const newest = contracts
    .filter(
      (contract) =>
        contract.templateId !== null &&
        finalTemplateIds.has(contract.templateId) &&
        contract.sharedLink &&
        LIVE_STATUSES.has(contract.status),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!newest) return { balance: null, invoice: null };
  const paid = newest.pandadocStatus === "document.paid" || newest.paidByCheck;
  return {
    balance: paid ? null : newest.sharedLink,
    invoice: newest.sharedLink,
  };
}
