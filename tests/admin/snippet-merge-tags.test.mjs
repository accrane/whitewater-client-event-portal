import assert from "node:assert/strict";
import test from "node:test";

import {
  EMAIL_SIGNATURE_TAG,
  appendEmailSignature,
  findSnippetPlaceholders,
  findUnfilledMergeTags,
  renderSnippetMergeTags,
} from "../../src/lib/ghl/snippet-merge-tags.ts";

const contact = {
  name: "John Smith",
  firstName: "John",
  lastName: "Smith",
  email: "john@example.com",
  phone: "+17045555555",
  companyName: "Happy Campers",
};
const event = {
  name: "Happy Campers Retreat",
  date: "November 20, 2026",
  portalLink: "https://groupsales.whitewater.org/e/abc",
  proposalLink: "https://app.pandadoc.com/document/v2?token=xyz",
  revisedProposalLink: "https://app.pandadoc.com/document/v2?token=rev",
  coordinator: { name: "Sam Rivers", email: "sam@whitewater.org" },
};

test("event tags fill from the event and its assigned coordinator", () => {
  const text = renderSnippetMergeTags(
    "{{contact.first_name}}, {{opportunity.assigned_to}} has your proposal for {{opportunity.groupevent_name}} on {{ opportunity.event_date }}: {{opportunity.portal_link}}",
    { contact, user: null, event },
  );
  assert.equal(
    text,
    "John, Sam Rivers has your proposal for Happy Campers Retreat on November 20, 2026: https://groupsales.whitewater.org/e/abc",
  );
});

test("the proposal link fills from the event, and stays flagged until there is one", () => {
  const snippet = "Your proposal: {{opportunity.proposal_link}}";
  assert.equal(
    renderSnippetMergeTags(snippet, { contact, user: null, event }),
    "Your proposal: https://app.pandadoc.com/document/v2?token=xyz",
  );
  const pending = renderSnippetMergeTags(snippet, {
    contact,
    user: null,
    event: { ...event, proposalLink: null },
  });
  assert.deepEqual(findUnfilledMergeTags(pending), ["{{opportunity.proposal_link}}"]);
  assert.equal(
    renderSnippetMergeTags("Updated: {{opportunity.revised_proposal_link}}", { contact, user: null, event }),
    "Updated: https://app.pandadoc.com/document/v2?token=rev",
  );
});

test("user tags are the signed-in GHL user when there is one", () => {
  const text = renderSnippetMergeTags("My name is {{user.first_name}} {{user.last_name}}", {
    contact,
    user: { name: "Alex Manager", email: "alex@whitewater.org" },
    event,
  });
  assert.equal(text, "My name is Alex Manager");
});

test("user tags fall back to the event's coordinator without a GHL user match", () => {
  const text = renderSnippetMergeTags("My name is {{user.first_name}} ({{user.email}})", {
    contact,
    user: { name: null, email: "austin@example.com" },
    event,
  });
  assert.equal(text, "My name is Sam (sam@whitewater.org)");
});

test("tags with no value stay in the text and are reported as unfilled", () => {
  const text = renderSnippetMergeTags(
    "Hi {{contact.first_name}}, {{opportunity.assigned_to}} from {{location.phone}} / {{location.phone}}",
    { contact, user: null, event: null },
  );
  assert.equal(text, "Hi John, {{opportunity.assigned_to}} from {{location.phone}} / {{location.phone}}");
  assert.deepEqual(findUnfilledMergeTags(text), [
    "{{opportunity.assigned_to}}",
    "{{location.phone}}",
  ]);
});

test("findUnfilledMergeTags is empty for fully rendered text", () => {
  assert.deepEqual(findUnfilledMergeTags("Hi John, see you on November 20."), []);
});

test("the signature tag is left for GHL and never reported as unfilled", () => {
  const text = renderSnippetMergeTags(
    "Thanks, {{user.first_name}}\n{{ user.email_signature }}\n{{location.phone}}",
    { contact, user: { name: "Alex Manager", email: null }, event },
  );
  assert.equal(text, "Thanks, Alex\n{{ user.email_signature }}\n{{location.phone}}");
  assert.deepEqual(findUnfilledMergeTags(text), ["{{location.phone}}"]);
});

test("appendEmailSignature ends the email with GHL's signature tag", () => {
  assert.equal(
    appendEmailSignature("<p>See you soon!</p>"),
    `<p>See you soon!</p>${EMAIL_SIGNATURE_TAG}`,
  );
});

test("appendEmailSignature leaves a message that already places the tag", () => {
  const html = "<p>Thanks!</p><p>{{user.email_signature}}</p><p>P.S. Parking is free.</p>";
  assert.equal(appendEmailSignature(html), html);
});

test("html mode escapes filled values", () => {
  const text = renderSnippetMergeTags(
    "<p>Hi {{contact.first_name}} of {{contact.company_name}}</p>",
    {
      contact: {
        name: "Sam <Lee>",
        firstName: "Sam",
        lastName: null,
        email: null,
        phone: null,
        companyName: "Smith & Sons",
      },
      user: null,
      event: null,
    },
    { html: true },
  );
  assert.equal(text, "<p>Hi Sam of Smith &amp; Sons</p>");
});

test("the contact's assigned user is the coordinator when the event has none", () => {
  const assignee = { name: "Dana Lake", email: "dana@whitewater.org" };
  const snippet = "My name is {{user.first_name}}. {{opportunity.assigned_to}}";
  const nobody = { name: null, email: "manager@example.com" };
  for (const noCoordinator of [null, { ...event, coordinator: null }]) {
    assert.equal(
      renderSnippetMergeTags(snippet, { contact, user: nobody, event: noCoordinator, assignee }),
      "My name is Dana. Dana Lake",
    );
  }
  assert.equal(
    renderSnippetMergeTags(snippet, { contact, user: nobody, event, assignee }),
    "My name is Sam. Sam Rivers",
  );
});

test("business.name is the contact's company", () => {
  assert.equal(
    renderSnippetMergeTags("Your proposal for {{business.name}}", { contact, user: null, event: null }),
    "Your proposal for Happy Campers",
  );
});

test("typed placeholders are found in text and HTML, web addresses are not", () => {
  assert.deepEqual(
    findSnippetPlaceholders(
      "<p>[Event-specific&nbsp;questions]</p><p>Pay: [<b>FINAL BALANCE LINK</b>] [FINAL BALANCE LINK]</p> [https://whitewater.org/x] [1]",
    ),
    ["[Event-specific questions]", "[FINAL BALANCE LINK]"],
  );
  assert.deepEqual(findSnippetPlaceholders("Hi Stacie, see you soon."), []);
});

test("the typed final balance and invoice notes fill like tags", () => {
  const paying = { ...event, finalBalanceLink: "https://app.pandadoc.com/v?a=1&b=2", finalInvoiceLink: "https://x.org/i" };
  assert.equal(
    renderSnippetMergeTags(
      "<p>Pay: [FINAL&nbsp;BALANCE LINK]</p><p>{{opportunity.final_invoice_link}} [Event-specific questions]</p>",
      { contact, user: null, event: paying },
      { html: true },
    ),
    "<p>Pay: https://app.pandadoc.com/v?a=1&amp;b=2</p><p>https://x.org/i [Event-specific questions]</p>",
  );
  const waiting = renderSnippetMergeTags("Pay: [FINAL BALANCE LINK]", { contact, user: null, event });
  assert.deepEqual(findSnippetPlaceholders(waiting), ["[FINAL BALANCE LINK]"]);
});
