import assert from "node:assert/strict";
import test from "node:test";

import {
  clearManualPaymentPatch,
  contractSyncPatch,
  contractValueMoved,
  contractsValueTotal,
  describeSignedRun,
  ghlStageOutcome,
  manualPaymentDecision,
  mapPandaDocStatus,
  pickContractRecipient,
  opportunityKnownMissing,
  proposalLinksToWrite,
  rejectionEmailDue,
  signedRunResultPatch,
} from "../../src/lib/contracts/sync-rules.ts";
import {
  failedSignedContractSteps,
  signedContractStepsToRun,
} from "../../src/lib/contracts/shared.ts";

const NOW = "2026-12-18T15:00:00.000Z";

// A sent contract as the sync reads it from the row.
const sentRow = {
  status: "sent",
  recipient_email: "Pat@Example.com",
  grand_total: 1200,
  viewed_at: null,
  completed_at: null,
  sent_at: "2026-12-01T10:00:00.000Z",
};

function details(overrides = {}) {
  return {
    status: "document.sent",
    recipients: [],
    grandTotal: null,
    dateCompleted: null,
    rejection: null,
    ...overrides,
  };
}

// ---- PandaDoc status → contract status -------------------------------------

test("PandaDoc statuses map onto contract statuses", () => {
  const cases = {
    "document.uploaded": "draft",
    "document.draft": "draft",
    "document.waiting_approval": "approval",
    "document.rejected": "rejected",
    "document.sent": "sent",
    "document.approved": "sent",
    "document.external_review": "sent",
    "document.viewed": "viewed",
    "document.completed": "completed",
    "document.declined": "declined",
    "document.voided": "voided",
    "": "sent",
  };
  for (const [raw, expected] of Object.entries(cases)) {
    assert.equal(mapPandaDocStatus(raw), expected, raw);
  }
});

test("signed but waiting for payment, and paid, both count as signed", () => {
  assert.equal(mapPandaDocStatus("document.waiting_pay"), "completed");
  assert.equal(mapPandaDocStatus("document.paid"), "completed");
});

// ---- The sync patch ----------------------------------------------------------

test("a sync records PandaDoc's raw status and total and clears the last error", () => {
  const patch = contractSyncPatch(
    sentRow,
    details({ status: "document.sent", grandTotal: 1350.5 }),
    NOW,
  );
  assert.equal(patch.status, "sent");
  assert.equal(patch.pandadoc_status, "document.sent");
  assert.equal(patch.grand_total, 1350.5);
  assert.equal(patch.last_error, null);
  // Already stamped as sent: not stamped again.
  assert.equal("sent_at" in patch, false);
});

test("without a PandaDoc total the row keeps its own", () => {
  const patch = contractSyncPatch({ ...sentRow, grand_total: "980.00" }, details(), NOW);
  assert.equal(patch.grand_total, 980);
});

test("the customer link is the contract recipient's, matched without case", () => {
  const recipients = [
    { email: "someone@else.com", hasCompleted: false, sharedLink: "https://p/other" },
    { email: "pat@example.com", hasCompleted: false, sharedLink: "https://p/pat" },
  ];
  assert.equal(
    contractSyncPatch(sentRow, details({ recipients }), NOW).pandadoc_shared_link,
    "https://p/pat",
  );
  assert.equal(pickContractRecipient(recipients, "PAT@example.com").sharedLink, "https://p/pat");
});

test("with no matching recipient the first link PandaDoc issued is used; none is null", () => {
  const recipients = [
    { email: "a@x.com", hasCompleted: false, sharedLink: null },
    { email: "b@x.com", hasCompleted: false, sharedLink: "https://p/b" },
  ];
  assert.equal(
    contractSyncPatch({ ...sentRow, recipient_email: null }, details({ recipients }), NOW)
      .pandadoc_shared_link,
    "https://p/b",
  );
  assert.equal(contractSyncPatch(sentRow, details(), NOW).pandadoc_shared_link, null);
});

test("first view, first send and completion are stamped once", () => {
  const viewed = contractSyncPatch(
    { ...sentRow, sent_at: null },
    details({ status: "document.viewed" }),
    NOW,
  );
  assert.equal(viewed.status, "viewed");
  assert.equal(viewed.viewed_at, NOW);
  assert.equal(viewed.sent_at, NOW);

  const viewedAgain = contractSyncPatch(
    { ...sentRow, status: "viewed", viewed_at: "2026-12-02T00:00:00Z" },
    details({ status: "document.viewed" }),
    NOW,
  );
  assert.equal("viewed_at" in viewedAgain, false);

  const signed = contractSyncPatch(
    { ...sentRow, status: "viewed" },
    details({ status: "document.completed", dateCompleted: "2026-12-10T09:00:00Z" }),
    NOW,
  );
  assert.equal(signed.status, "completed");
  assert.equal(signed.completed_at, "2026-12-10T09:00:00Z");

  const signedNoDate = contractSyncPatch(sentRow, details({ status: "document.waiting_pay" }), NOW);
  assert.equal(signedNoDate.completed_at, NOW);

  const resynced = contractSyncPatch(
    { ...sentRow, status: "completed", completed_at: "2026-12-10T09:00:00Z" },
    details({ status: "document.paid" }),
    NOW,
  );
  assert.equal("completed_at" in resynced, false);
  assert.equal(resynced.pandadoc_status, "document.paid");
});

test("a draft is not stamped as sent", () => {
  const patch = contractSyncPatch(
    { ...sentRow, status: "draft", sent_at: null },
    details({ status: "document.draft" }),
    NOW,
  );
  assert.equal(patch.status, "draft");
  assert.equal("sent_at" in patch, false);
});

test("a stale 'sent' never regresses a signed, declined or voided contract", () => {
  for (const status of ["completed", "declined", "voided"]) {
    const patch = contractSyncPatch(
      { ...sentRow, status },
      details({ status: "document.sent" }),
      NOW,
    );
    assert.equal("status" in patch, false, status);
    // The raw status is still recorded.
    assert.equal(patch.pandadoc_status, "document.sent");
  }
});

test("one final status can replace another (a signed contract voided in PandaDoc)", () => {
  const patch = contractSyncPatch(
    { ...sentRow, status: "completed" },
    details({ status: "document.voided" }),
    NOW,
  );
  assert.equal(patch.status, "voided");
});

test("a rejection keeps the approver's note and stamps the first sighting", () => {
  const rejection = { byName: "Sam Manager", byEmail: "sam@x.com", message: "Fix the rate" };
  const first = contractSyncPatch(
    { ...sentRow, status: "approval" },
    details({ status: "document.rejected", rejection }),
    NOW,
  );
  assert.equal(first.status, "rejected");
  assert.equal(first.review_notes, "Fix the rate");
  assert.equal(first.rejected_by, "Sam Manager");
  assert.equal(first.rejected_at, NOW);

  const again = contractSyncPatch(
    { ...sentRow, status: "rejected" },
    details({ status: "document.rejected", rejection }),
    NOW,
  );
  assert.equal("rejected_at" in again, false);

  const emailOnly = contractSyncPatch(
    { ...sentRow, status: "approval" },
    details({
      status: "document.rejected",
      rejection: { byName: null, byEmail: "sam@x.com", message: null },
    }),
    NOW,
  );
  assert.equal(emailOnly.rejected_by, "sam@x.com");
  assert.equal(emailOnly.review_notes, null);
});

test("leaving 'rejected' clears the rejection so the next one starts afresh", () => {
  const patch = contractSyncPatch(
    { ...sentRow, status: "rejected" },
    details({ status: "document.waiting_approval" }),
    NOW,
  );
  assert.equal(patch.status, "approval");
  assert.equal(patch.review_notes, null);
  assert.equal(patch.rejected_at, null);
  assert.equal(patch.rejected_by, null);
  assert.equal(patch.rejection_notified_at, null);
});

test("the rejection email goes once per rejection, until it is sent", () => {
  const rejected = {
    status: "rejected",
    rejected_at: "2026-12-18T10:00:00Z",
    rejection_notified_at: null,
  };
  assert.equal(rejectionEmailDue(rejected), true);
  assert.equal(
    rejectionEmailDue({ ...rejected, rejection_notified_at: "2026-12-18T10:01:00Z" }),
    false,
  );
  // Notified for an earlier rejection: this one is new.
  assert.equal(
    rejectionEmailDue({ ...rejected, rejection_notified_at: "2026-12-01T10:00:00Z" }),
    true,
  );
  assert.equal(rejectionEmailDue({ ...rejected, status: "sent" }), false);
  assert.equal(rejectionEmailDue({ ...rejected, rejected_at: null }), false);
});

// ---- Event value ---------------------------------------------------------------

test("the event value adds PandaDoc totals, else subtotals, to the cent", () => {
  assert.equal(
    contractsValueTotal([
      { grand_total: 1000.1, subtotal: 900 },
      { grand_total: null, subtotal: "200.2" },
      { grand_total: null, subtotal: null },
    ]),
    1200.3,
  );
  assert.equal(contractsValueTotal([]), 0);
});

test("the value moves on a new total or a status entering or leaving the count", () => {
  const before = { status: "sent", grand_total: 500 };
  assert.equal(contractValueMoved(before, { status: "viewed", grand_total: 500 }), false);
  assert.equal(contractValueMoved(before, { status: "sent", grand_total: 550 }), true);
  assert.equal(contractValueMoved(before, { status: "voided", grand_total: 500 }), true);
  assert.equal(contractValueMoved(before, { status: "declined", grand_total: 500 }), true);
  assert.equal(contractValueMoved(before, { status: "completed", grand_total: "500" }), false);
});

// ---- Proposal links ------------------------------------------------------------

test("proposal links are written only when they change", () => {
  const computed = { proposal: "https://p/1", revisedProposal: null };
  assert.equal(
    proposalLinksToWrite(computed, { proposal: "https://p/1", revisedProposal: null }, new Set()),
    null,
  );
  assert.equal(proposalLinksToWrite({ proposal: null, revisedProposal: null }, undefined, new Set()), null);
  assert.deepEqual(proposalLinksToWrite(computed, undefined, new Set()), computed);
});

test("a link the portal wrote is cleared; one from before the portal stays", () => {
  const none = { proposal: null, revisedProposal: null };
  assert.deepEqual(
    proposalLinksToWrite(none, { proposal: "https://p/ours" }, new Set(["https://p/ours"])),
    none,
  );
  assert.equal(
    proposalLinksToWrite(none, { proposal: "https://ghl/legacy" }, new Set(["https://p/ours"])),
    null,
  );
  assert.deepEqual(
    proposalLinksToWrite(
      { proposal: "https://p/new", revisedProposal: null },
      { proposal: "https://ghl/legacy" },
      new Set(["https://p/new"]),
    ),
    { proposal: "https://p/new", revisedProposal: null },
  );
});

test("only the opportunity recorded as deleted in GHL is skipped", () => {
  assert.equal(opportunityKnownMissing({ missingOpportunityId: "opp1" }, "opp1"), true);
  assert.equal(opportunityKnownMissing({ missingOpportunityId: "opp1" }, "opp2"), false);
  assert.equal(opportunityKnownMissing({ links: {} }, "opp1"), false);
  assert.equal(opportunityKnownMissing(null, "opp1"), false);
});

// ---- Paying by check / first payment received ----------------------------------

const signedRow = {
  status: "completed",
  pandadoc_status: "document.waiting_pay",
  pay_by_check_at: null,
  manual_payment_kind: null,
};

test("only a signed, unpaid contract can be marked", () => {
  assert.deepEqual(manualPaymentDecision({ ...signedRow, status: "sent" }, "check", "Ann", NOW), {
    ok: false,
    error: "Only a signed contract can be marked as paying by check.",
  });
  assert.deepEqual(
    manualPaymentDecision({ ...signedRow, status: "viewed" }, "first_payment", "Ann", NOW),
    { ok: false, error: "Only a signed contract can have its first payment marked." },
  );
  assert.deepEqual(
    manualPaymentDecision({ ...signedRow, pandadoc_status: "document.paid" }, "check", "Ann", NOW),
    { ok: false, error: "PandaDoc already shows this contract as paid." },
  );
});

test("marking records who and when, and clears rooms_booked_at so the rooms book now", () => {
  const decision = manualPaymentDecision(signedRow, "check", "Ann", NOW);
  assert.deepEqual(decision, {
    ok: true,
    patch: {
      pay_by_check_at: NOW,
      pay_by_check_by: "Ann",
      manual_payment_kind: "check",
      rooms_booked_at: null,
    },
  });
  // With the mark on the row, the rooms step (and the Booked stage) run.
  const marked = {
    signedActionsAppliedAt: "2026-12-10T00:00:00Z",
    signedActionsPending: [],
    signedPdfPath: "contracts/e/c.pdf",
    pandadocStatus: "document.waiting_pay",
    payByCheckAt: NOW,
    roomsBookedAt: null,
  };
  assert.deepEqual(signedContractStepsToRun(marked), ["reservations", "ghl_stage"]);
});

test("a contract signed before rooms waited for payment books again when marked", () => {
  // Stamped rooms_booked_at at signing; the mark clears it, so the step runs.
  const decision = manualPaymentDecision(signedRow, "first_payment", null, NOW);
  assert.equal(decision.ok && decision.patch.rooms_booked_at, null);
  assert.equal(decision.ok && decision.patch.manual_payment_kind, "first_payment");
});

test("clicking the same mark again changes nothing; switching kind only relabels", () => {
  const marked = { ...signedRow, pay_by_check_at: "2026-12-11T00:00:00Z", manual_payment_kind: "check" };
  assert.deepEqual(manualPaymentDecision(marked, "check", "Ann", NOW), { ok: true, patch: null });
  assert.deepEqual(manualPaymentDecision(marked, "first_payment", "Ann", NOW), {
    ok: true,
    patch: { manual_payment_kind: "first_payment" },
  });
});

test("clearing the mark drops the rooms debt unless PandaDoc shows it paid", () => {
  const marked = {
    pay_by_check_at: "2026-12-11T00:00:00Z",
    pandadoc_status: "document.waiting_pay",
    signed_actions_pending: ["reservations", "signed_pdf"],
  };
  assert.deepEqual(clearManualPaymentPatch(marked), {
    pay_by_check_at: null,
    pay_by_check_by: null,
    manual_payment_kind: null,
    rooms_booked_at: null,
    signed_actions_pending: ["signed_pdf"],
  });
  assert.deepEqual(clearManualPaymentPatch({ ...marked, pandadoc_status: "document.paid" }), {
    pay_by_check_at: null,
    pay_by_check_by: null,
    manual_payment_kind: null,
  });
  assert.equal(clearManualPaymentPatch({ ...marked, pay_by_check_at: null }), null);
});

// ---- Signed-contract runs and retries ---------------------------------------------

test("the GHL stage step: moved, nothing to move, or an error to retry", () => {
  assert.equal(ghlStageOutcome({ ok: true }), "booked");
  assert.equal(
    ghlStageOutcome({ ok: false, skipped: true, error: "Event has no GHL opportunity id" }),
    "skipped: Event has no GHL opportunity id",
  );
  const failed = ghlStageOutcome({ ok: false, skipped: false, error: "GHL responded 503" });
  assert.equal(failed, "error: GHL responded 503");
  assert.deepEqual(failedSignedContractSteps({ ghl_stage: failed }), ["ghl_stage"]);
});

test("a run writes back what is still owed, hands the lease back and records the PDF", () => {
  const outcomes = {
    reservations: "booked",
    ghl_stage: "error: GHL responded 503",
    signed_pdf: "contracts/e1/c1.pdf",
  };
  assert.deepEqual(
    signedRunResultPatch(
      failedSignedContractSteps(outcomes),
      outcomes,
      { ok: true, bucket: "portal", path: "contracts/e1/c1.pdf" },
      NOW,
    ),
    {
      signed_actions_pending: ["ghl_stage"],
      signed_actions_running_until: null,
      rooms_booked_at: NOW,
      signed_pdf_bucket: "portal",
      signed_pdf_path: "contracts/e1/c1.pdf",
    },
  );
});

test("rooms that failed to book are not stamped booked, and stay owed", () => {
  const outcomes = { reservations: "error: database down" };
  const patch = signedRunResultPatch(
    failedSignedContractSteps(outcomes),
    outcomes,
    { ok: false },
    NOW,
  );
  assert.deepEqual(patch, {
    signed_actions_pending: ["reservations"],
    signed_actions_running_until: null,
  });
});

const firstRunRow = {
  signed_actions_applied_at: null,
  signed_actions_pending: [],
  pay_by_check_at: null,
  pay_by_check_by: null,
  pandadoc_status: "document.waiting_pay",
  manual_payment_kind: null,
};
const afterSigning = { ...firstRunRow, signed_actions_applied_at: "2026-12-10T00:00:00Z" };

test("the signature run is logged as contract_signed", () => {
  const steps = ["ghl_stage", "follow_ups", "signed_pdf"];
  const ok = describeSignedRun(firstRunRow, steps, { ghl_stage: "booked" }, []);
  assert.equal(ok.eventType, "contract_signed");
  assert.equal(ok.status, "success");
  assert.match(ok.message, /Rooms stay held until the first payment/);

  const partial = describeSignedRun(firstRunRow, steps, {}, ["signed_pdf"]);
  assert.equal(partial.status, "warning");
  assert.match(partial.message, /will be retried automatically/);

  const paidAtSigning = describeSignedRun(
    { ...firstRunRow, pandadoc_status: "document.paid" },
    ["reservations", ...steps],
    { reservations: "booked" },
    [],
  );
  assert.match(paidAtSigning.message, /Contract signed and paid in PandaDoc: rooms booked/);
});

test("the first payment is logged as contract_paid, saying how it was paid", () => {
  const steps = ["reservations", "ghl_stage"];
  const paid = describeSignedRun(
    { ...afterSigning, pandadoc_status: "document.paid" },
    steps,
    { reservations: "booked", ghl_stage: "booked" },
    [],
  );
  assert.equal(paid.eventType, "contract_paid");
  assert.equal(
    paid.message,
    "Contract paid in PandaDoc: the event's held rooms are now booked and the GHL opportunity is in Booked.",
  );

  const check = describeSignedRun(
    { ...afterSigning, pay_by_check_at: NOW, pay_by_check_by: "Ann", manual_payment_kind: "check" },
    steps,
    { reservations: "booked", ghl_stage: "error: GHL responded 503" },
    ["ghl_stage"],
  );
  assert.equal(check.status, "warning");
  assert.equal(
    check.message,
    "Contract marked as paying by check by Ann: the event's held rooms are now booked; moving the GHL opportunity to Booked failed and will be retried.",
  );

  const installment = describeSignedRun(
    { ...afterSigning, pay_by_check_at: NOW, manual_payment_kind: "first_payment" },
    steps,
    { reservations: "error: database down", ghl_stage: "booked" },
    ["reservations"],
  );
  assert.equal(
    installment.message,
    "Contract first payment of a PandaDoc payment plan marked received; booking the event's rooms failed and will be retried automatically.",
  );
});

test("a mark PandaDoc has since overtaken reads as paid in PandaDoc", () => {
  const run = describeSignedRun(
    { ...afterSigning, pay_by_check_at: NOW, pandadoc_status: "document.paid" },
    ["reservations"],
    { reservations: "booked" },
    [],
  );
  assert.match(run.message, /^Contract paid in PandaDoc/);
});

test("retrying a rooms step that failed before is a retry, not a new payment", () => {
  const run = describeSignedRun(
    { ...afterSigning, signed_actions_pending: ["reservations"], pandadoc_status: "document.paid" },
    ["reservations"],
    { reservations: "booked" },
    [],
  );
  assert.equal(run.eventType, "contract_signed_retry");
  assert.equal(run.message, "Signed-contract steps that failed earlier have now finished.");

  const stillFailing = describeSignedRun(
    { ...afterSigning, signed_actions_pending: ["signed_pdf"] },
    ["signed_pdf"],
    { signed_pdf: "error: Bucket not found" },
    ["signed_pdf"],
  );
  assert.equal(stillFailing.eventType, "contract_signed_retry");
  assert.equal(stillFailing.status, "warning");
});
