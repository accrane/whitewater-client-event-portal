import assert from "node:assert/strict";
import test from "node:test";

import { sanitizeRichHtml } from "../../src/lib/html/sanitize.ts";
import { isInsideTag, isUnsafeUrlValue } from "../../src/lib/merge-tags/attribute-guard.ts";

test("isInsideTag tells tag markup from text", () => {
  const html = '<p>Hi {{event.name}} <a href="{{event.name}}">x</a></p>';
  assert.equal(isInsideTag(html, html.indexOf("{{")), false);
  assert.equal(isInsideTag(html, html.lastIndexOf("{{")), true);
});

test("isUnsafeUrlValue flags script schemes, even split by whitespace", () => {
  assert.equal(isUnsafeUrlValue("javascript:alert(1)"), true);
  assert.equal(isUnsafeUrlValue(" JavaScript:alert(1)"), true);
  assert.equal(isUnsafeUrlValue("java\tscript:alert(1)"), true);
  assert.equal(isUnsafeUrlValue("data:text/html,hi"), true);
  assert.equal(isUnsafeUrlValue("vbscript:x"), true);
  assert.equal(isUnsafeUrlValue("https://example.com"), false);
  assert.equal(isUnsafeUrlValue("mailto:pat@example.com"), false);
  assert.equal(isUnsafeUrlValue("Smith & Sons Retreat"), false);
});

test("sanitizing after merge tags resolve drops a script link", () => {
  const resolved = '<p><a href="javascript:alert(1)">Event</a></p>';
  const clean = sanitizeRichHtml(resolved);
  assert.ok(!clean.includes("javascript"));
  assert.match(clean, /Event/);
});
