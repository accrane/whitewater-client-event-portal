import assert from "node:assert/strict";
import test from "node:test";

import { buildContractRejectedEmail } from "../../src/lib/email/contract-rejected.ts";

const base = {
  coordinatorName: "Sam Rivers",
  contractName: "Event Contract",
  eventName: "Acme Retreat",
  rejectedBy: "Danielle Maddox",
  notes: "Catering total is wrong — use the buffet price.\nAlso add parking.",
  contractsUrl: "https://groupsales.whitewater.org/admin/events/abc/contracts",
};

test("subject names the contract and event; body carries the manager's notes", () => {
  const email = buildContractRejectedEmail(base);
  assert.equal(email.subject, "Contract needs changes: Event Contract (Acme Retreat)");
  assert.match(email.text, /^Hi Sam,/);
  assert.match(email.text, /rejected in PandaDoc's approval step by Danielle Maddox/);
  assert.match(email.text, /Notes from the manager:\nCatering total is wrong/);
  assert.match(email.html, /Catering total is wrong — use the buffet price\.\nAlso add parking\./);
  assert.match(email.text, new RegExp(base.contractsUrl.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")));
});

test("a blank note and an unknown approver read plainly, and HTML is escaped", () => {
  const email = buildContractRejectedEmail({
    ...base,
    coordinatorName: null,
    rejectedBy: null,
    notes: "  ",
    contractName: "Contract <v2> & co",
  });
  assert.match(email.text, /^Hi,/);
  assert.match(email.text, /approval step\.\n/);
  assert.match(email.text, /No notes were added/);
  assert.match(email.html, /Contract &lt;v2&gt; &amp; co/);
  assert.doesNotMatch(email.html, /Notes from the manager/);
});
