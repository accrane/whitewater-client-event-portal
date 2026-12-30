import assert from "node:assert/strict";
import test from "node:test";

import {
  buildContractApprovalEmail,
  parseEmailList,
} from "../../src/lib/email/contract-approval.ts";

const base = {
  contractName: "Event Contract",
  eventName: "Acme <Retreat>",
  submittedBy: "sam@example.com",
  total: "$1,250.00",
  pandadocUrl: "https://app.pandadoc.com/a/#/documents/abc",
  contractsUrl: "https://portal.example.com/admin/events/e1/contracts",
};

test("says what is waiting, who sent it and where to approve it", () => {
  const email = buildContractApprovalEmail(base);
  assert.equal(email.subject, "Contract needs approval: Event Contract (Acme <Retreat>)");
  assert.match(email.text, /submitted by sam@example\.com\. The total is \$1,250\.00\./);
  assert.ok(email.text.includes(base.pandadocUrl) && email.text.includes(base.contractsUrl));
  assert.match(email.html, /Acme &lt;Retreat&gt;/);
  assert.match(email.html, /Review in PandaDoc/);
});

test("falls back to the portal without a PandaDoc link", () => {
  const email = buildContractApprovalEmail({
    ...base,
    pandadocUrl: null,
    submittedBy: null,
    total: null,
  });
  assert.doesNotMatch(email.html, /Review in PandaDoc/);
  assert.match(email.html, /Open the contracts/);
  assert.doesNotMatch(email.text, /submitted by|total/);
});

test("the approver list ignores blanks, repeats and non-addresses", () => {
  assert.deepEqual(parseEmailList("a@x.com, B@x.com;a@x.com, "), ["a@x.com", "b@x.com"]);
  assert.deepEqual(parseEmailList("none"), []);
});
