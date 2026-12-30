import assert from "node:assert/strict";
import test from "node:test";

import { buildContractApprovedEmail } from "../../src/lib/email/contract-approved.ts";

const base = {
  coordinatorName: "Sam Rivers",
  contractName: "Event Contract",
  eventName: "Acme <Retreat>",
  contractsUrl: "https://portal.example.com/admin/events/e1/contracts",
};

test("tells the coordinator it's approved and what to do next", () => {
  const email = buildContractApprovedEmail(base);
  assert.equal(email.subject, "Contract approved: Event Contract (Acme <Retreat>)");
  assert.match(email.text, /^Hi Sam,/);
  assert.match(email.text, /ready for the client to sign/);
  assert.match(email.text, /isn't emailed automatically/);
  assert.ok(email.text.includes(base.contractsUrl) && email.html.includes(base.contractsUrl));
  assert.match(email.html, /Acme &lt;Retreat&gt;/);
});

test("greets without a name when there isn't one", () => {
  assert.match(buildContractApprovedEmail({ ...base, coordinatorName: null }).text, /^Hi,/);
});
