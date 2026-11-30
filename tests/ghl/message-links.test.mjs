import assert from "node:assert/strict";
import test from "node:test";

import { linkLabel, splitMessageLinks } from "../../src/lib/ghl/message-links.ts";

const UNSUBSCRIBE =
  "https://services.msgsndr.com/emails/builder/unsubscribe-view/RVMK/UhaR?email=someone%40example.com&message_id=XX&token=eyJ.eyJ.1y1_FF";

test("a bracketed link alone on its line joins the line above as a chip", () => {
  const pieces = splitMessageLinks(
    `If you no longer wish to receive these emails you may unsubscribe\n[${UNSUBSCRIBE}]`,
  );
  assert.deepEqual(pieces, [
    { kind: "text", text: "If you no longer wish to receive these emails you may unsubscribe" },
    { kind: "link", href: UNSUBSCRIBE, label: "services.msgsndr.com" },
  ]);
});

test("htmlToText's 'label (url)' keeps the label and drops the printed address", () => {
  assert.deepEqual(
    splitMessageLinks("View your proposal (https://app.pandadoc.com/s/abc123) today."),
    [
      { kind: "text", text: "View your proposal" },
      { kind: "link", href: "https://app.pandadoc.com/s/abc123", label: "app.pandadoc.com" },
      { kind: "text", text: " today." },
    ],
  );
});

test("angle-bracket links are handled like bracketed ones", () => {
  assert.deepEqual(splitMessageLinks("Our site <https://www.whitewater.org/groups>"), [
    { kind: "text", text: "Our site" },
    { kind: "link", href: "https://www.whitewater.org/groups", label: "whitewater.org" },
  ]);
});

test("a bare link in a text keeps sentence punctuation outside the link", () => {
  assert.deepEqual(splitMessageLinks("Here it is: https://whitewater.org/a?b=1. Thanks!"), [
    { kind: "text", text: "Here it is: " },
    { kind: "link", href: "https://whitewater.org/a?b=1", label: "whitewater.org" },
    { kind: "text", text: ". Thanks!" },
  ]);
});

test("a wrapped link with words on its line stays on that line", () => {
  assert.deepEqual(splitMessageLinks("Hi\nClick here [https://x.com/a] please"), [
    { kind: "text", text: "Hi\nClick here" },
    { kind: "link", href: "https://x.com/a", label: "x.com" },
    { kind: "text", text: " please" },
  ]);
});

test("text without links comes back as one text piece", () => {
  assert.deepEqual(splitMessageLinks("See you Saturday (10am)."), [
    { kind: "text", text: "See you Saturday (10am)." },
  ]);
  assert.deepEqual(splitMessageLinks(""), []);
});

test("only http and https addresses become links", () => {
  assert.deepEqual(splitMessageLinks("javascript:alert(1) and ftp://x.com/f"), [
    { kind: "text", text: "javascript:alert(1) and ftp://x.com/f" },
  ]);
});

test("linkLabel drops www and falls back to the address when it can't parse", () => {
  assert.equal(linkLabel("https://www.example.com/x"), "example.com");
  assert.equal(linkLabel("not a url"), "not a url");
});
