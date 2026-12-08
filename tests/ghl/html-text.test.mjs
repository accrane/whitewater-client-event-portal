import assert from "node:assert/strict";
import test from "node:test";

import {
  BULLET,
  EMAIL_BODY_STYLE,
  htmlToText,
  linkifyHtml,
  stripQuotedReply,
  SUB_BULLET,
  textToEmailHtml,
  wrapEmailBody,
} from "../../src/lib/ghl/html-text.ts";

test("list items become bullet lines, one per item, even when GHL wraps them in <p>", () => {
  const html =
    '<p>Please send:</p><ul><li aria-level="1"><p role="presentation">Grade Level:</p></li>' +
    '<li aria-level="1"><p role="presentation">Lunch Plans:</p></li></ul><p>Thanks!</p>';
  assert.equal(
    htmlToText(html),
    ["Please send:", `${BULLET} Grade Level:`, `${BULLET} Lunch Plans:`, "", "Thanks!"].join("\n"),
  );
});

test("ordered lists are numbered", () => {
  assert.equal(
    htmlToText("<ol><li>Arrive</li><li>Check in</li></ol><p>Done</p>"),
    ["1. Arrive", "2. Check in", "", "Done"].join("\n"),
  );
});

test("links keep their address; a bare-URL link stays a URL", () => {
  assert.equal(
    htmlToText('<p>See our <a href="https://whitewater.org/field-trips/"><u>packages</u></a> today.</p>'),
    "See our packages (https://whitewater.org/field-trips/) today.",
  );
  assert.equal(
    htmlToText('<p><a href="https://x.org/a?b=1&amp;c=2">https://x.org/a?b=1&amp;c=2</a></p>'),
    "https://x.org/a?b=1&c=2",
  );
});

test("nbsp-only paragraphs collapse to a single blank line", () => {
  assert.equal(
    htmlToText("<p>One</p><p>&nbsp;</p><p>&nbsp;</p><p>Two&nbsp;&nbsp;</p>"),
    "One\n\nTwo",
  );
});

test("table cells land on their own lines", () => {
  assert.equal(
    htmlToText("<table><tr><td><p><strong>Wildwoods</strong></p></td></tr><tr><td>Half day</td></tr></table>"),
    "Wildwoods\n\nHalf day",
  );
});

test("textToEmailHtml builds paragraphs, bullet and numbered lists, and links", () => {
  const text = [
    "Hi Dana,",
    "",
    "Please send:",
    `${BULLET} Grade Level`,
    "- Lunch Plans",
    "",
    "Then:",
    "1. Arrive",
    "2. Check in",
    "",
    "Details: https://whitewater.org/field-trips/.",
    "Thanks <3",
  ].join("\n");
  assert.equal(
    textToEmailHtml(text),
    "<p>Hi Dana,</p>" +
      "<p>Please send:</p><ul><li>Grade Level</li><li>Lunch Plans</li></ul>" +
      "<p>Then:</p><ol><li>Arrive</li><li>Check in</li></ol>" +
      '<p>Details: <a href="https://whitewater.org/field-trips/">https://whitewater.org/field-trips/</a>.<br/>Thanks &lt;3</p>',
  );
});

test("a snippet survives the round trip with its list intact", () => {
  const html = "<p>Send me:</p><ul><li><p>Grade Level:</p></li><li><p>Lunch Plans:</p></li></ul><p>Thanks</p>";
  assert.equal(
    textToEmailHtml(htmlToText(html)),
    "<p>Send me:</p><ul><li>Grade Level:</li><li>Lunch Plans:</li></ul><p>Thanks</p>",
  );
});

test("wrapEmailBody puts the email font on one wrapper and leaves an empty body alone", () => {
  assert.equal(
    wrapEmailBody("<p>Hi Dana,</p>"),
    `<div style="${EMAIL_BODY_STYLE}"><p>Hi Dana,</p></div>`,
  );
  assert.equal(wrapEmailBody(""), "");
  // The style sits inside a double-quoted attribute.
  assert.ok(!EMAIL_BODY_STYLE.includes('"'));
});

// Outlook's HTML: \r\n all through the source, <div>-wrapped list items,
// nested lists as siblings of the <li>, a signature of &nbsp; paragraphs and
// the quoted original under a From:/Sent: header.
const OUTLOOK_REPLY = [
  '<html>\r\n<head>\r\n<style type="text/css"> P {margin-top:0;} </style>\r\n</head>\r\n<body>\r\n',
  '<div class="elementToProof">\r\nWould love to go the day pass\r\nroute!&nbsp;</div>\r\n',
  '<ul>\r\n<li>\r\n<div>Preferred Date:</div>\r\n</li><ul>\r\n<li>\r\n<div>May 2027</div>\r\n</li></ul>\r\n',
  '<li>\r\n<div>Guest Count:</div>\r\n</li><ul>\r\n<li>\r\n<div>20 guests</div>\r\n</li></ul>\r\n</ul>\r\n',
  '<p>\r\n<span><b>Savannah Tinsley</b></span></p>\r\n<p>\r\n<span><b>&nbsp;</b></span></p>\r\n',
  '<p>\r\n<span>Whitewater</span></p>\r\n<!--[if mso]><style>p{}</style><![endif]-->\r\n',
  '<div id="divRplyFwdMsg"><b>From:</b> Whitewater &lt;groupsales@whitewater.org&gt;<br>\r\n',
  '<b>Sent:</b> Saturday, November 28, 2026 2:05 PM<br>\r\n<b>Subject:</b> Your event</div>\r\n',
  '<div>Hi Savannah,</div>\r\n</body>\r\n</html>',
].join("");

test("Outlook source line breaks don't become blank lines or split bullets", () => {
  assert.equal(
    stripQuotedReply(htmlToText(OUTLOOK_REPLY)),
    [
      "Would love to go the day pass route!",
      `${BULLET} Preferred Date:`,
      `    ${SUB_BULLET} May 2027`,
      `${BULLET} Guest Count:`,
      `    ${SUB_BULLET} 20 guests`,
      "",
      "Savannah Tinsley",
      "",
      "Whitewater",
    ].join("\n"),
  );
});

test("a <pre> block keeps its line breaks", () => {
  assert.equal(htmlToText("<p>Times:</p><pre>9am  arrive\n10am raft</pre>"), "Times:\n9am  arrive\n10am raft");
});

test("numbered lists count per list, nested bullets indent", () => {
  assert.equal(
    htmlToText("<ol><li>Arrive<ul><li>Lot B</li></ul></li><li>Raft</li></ol>"),
    ["1. Arrive", `    ${SUB_BULLET} Lot B`, "2. Raft"].join("\n"),
  );
});

test("a nested bullet in the compose box goes back out as a list item", () => {
  assert.equal(
    textToEmailHtml(`${BULLET} Arrive\n    ${SUB_BULLET} Lot B`),
    "<ul><li>Arrive</li><li>Lot B</li></ul>",
  );
});

test("linkifyHtml links bare URLs but not ones already in links or attributes", () => {
  assert.equal(
    linkifyHtml("<p>Portal: https://groupsales.whitewater.org/e/abc.</p>"),
    '<p>Portal: <a href="https://groupsales.whitewater.org/e/abc">https://groupsales.whitewater.org/e/abc</a>.</p>',
  );
  const linked = '<p><a href="https://whitewater.org/x">https://whitewater.org/x</a></p>';
  assert.equal(linkifyHtml(linked), linked);
  assert.equal(
    linkifyHtml("<p>a https://x.org/?a=1&amp;b=2 b</p>"),
    '<p>a <a href="https://x.org/?a=1&amp;b=2">https://x.org/?a=1&amp;b=2</a> b</p>',
  );
});
