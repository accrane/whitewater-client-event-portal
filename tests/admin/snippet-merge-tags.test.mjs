import assert from "node:assert/strict";
import test from "node:test";

import {
  EMAIL_SIGNATURE_TAG,
  appendEmailSignature,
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
    "Hi {{contact.first_name}}, {{opportunity.assigned_to}} from {{business.name}} / {{business.name}}",
    { contact, user: null, event: null },
  );
  assert.equal(text, "Hi John, {{opportunity.assigned_to}} from {{business.name}} / {{business.name}}");
  assert.deepEqual(findUnfilledMergeTags(text), [
    "{{opportunity.assigned_to}}",
    "{{business.name}}",
  ]);
});

test("findUnfilledMergeTags is empty for fully rendered text", () => {
  assert.deepEqual(findUnfilledMergeTags("Hi John, see you on November 20."), []);
});

test("the signature tag is left for GHL and never reported as unfilled", () => {
  const text = renderSnippetMergeTags(
    "Thanks, {{user.first_name}}\n{{ user.email_signature }}\n{{business.name}}",
    { contact, user: { name: "Alex Manager", email: null }, event },
  );
  assert.equal(text, "Thanks, Alex\n{{ user.email_signature }}\n{{business.name}}");
  assert.deepEqual(findUnfilledMergeTags(text), ["{{business.name}}"]);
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
