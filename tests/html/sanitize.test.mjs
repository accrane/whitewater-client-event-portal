import assert from "node:assert/strict";
import test from "node:test";

import { messageDisplayHtml, sanitizeEmailHtml, sanitizeRichHtml } from "../../src/lib/html/sanitize.ts";

test("formatting survives as real HTML, not escaped text", () => {
  const html =
    "<p>Hello <strong>there</strong> <em>friend</em></p>" +
    "<ul><li>Water shoes</li></ul><ol><li>Arrive</li></ol><p>Line<br>break</p>";
  assert.equal(sanitizeRichHtml(html), html);
  assert.equal(sanitizeRichHtml("<p>hello</p>"), "<p>hello</p>");
});

test("pasted styling is stripped but the structure stays", () => {
  assert.equal(
    sanitizeRichHtml(
      '<p dir="ltr" style="line-height:1.38"><strong style="font-family:Arial;color:#222">Bring</strong> ' +
        '<span class="x" role="button" tabindex="0" style="color:red">sunscreen</span></p>',
    ),
    "<p><strong>Bring</strong> <span>sunscreen</span></p>",
  );
});

test("scripts, handlers and embeds are removed", () => {
  assert.equal(sanitizeRichHtml("<p>a</p><script>alert(1)</script>"), "<p>a</p>");
  assert.equal(sanitizeRichHtml('<p onclick="alert(1)">a</p>'), "<p>a</p>");
  assert.equal(
    sanitizeRichHtml('<iframe src="https://evil.test"></iframe><form><input></form><p>ok</p>'),
    "<p>ok</p>",
  );
  assert.equal(sanitizeRichHtml("<style>p{display:none}</style><p>ok</p>"), "<p>ok</p>");
  const img = sanitizeRichHtml('<img src="https://cdn.test/map.png" onerror="alert(1)">');
  assert.equal(img, '<img src="https://cdn.test/map.png">');
});

test("links keep safe addresses and open in a new tab", () => {
  assert.equal(
    sanitizeRichHtml('<a href="https://whitewater.org/map">Map</a>'),
    '<a href="https://whitewater.org/map" target="_blank" rel="noopener noreferrer">Map</a>',
  );
  const js = sanitizeRichHtml('<a href="javascript:alert(1)">x</a>');
  assert.doesNotMatch(js, /javascript/i);
  assert.match(sanitizeRichHtml('<a href="mailto:groups@whitewater.org">Email</a>'), /href="mailto:/);
});

test("images: editor uploads and https only", () => {
  const upload = '<img src="data:image/jpeg;base64,/9j/4AAQSkZJRg==" alt="Map">';
  assert.match(sanitizeRichHtml(upload), /src="data:image\/jpeg;base64,/);
  assert.equal(sanitizeRichHtml('<img src="data:text/html;base64,PHNjcmlwdD4=">'), "");
  assert.equal(sanitizeRichHtml('<img src="data:image/svg+xml;base64,PHN2Zz4=">'), "");
  assert.equal(sanitizeRichHtml('<img src="/relative.png">'), "");
  assert.equal(sanitizeRichHtml('<img src="http://insecure.test/a.png">'), "");
});

test("merge tags, entities and empty input pass through", () => {
  assert.equal(
    sanitizeRichHtml("<p>See you {{event.date}}&nbsp;at {{event.arrival_time}}</p>"),
    "<p>See you {{event.date}}&nbsp;at {{event.arrival_time}}</p>",
  );
  assert.equal(sanitizeRichHtml(""), "");
  assert.equal(sanitizeRichHtml(null), "");
  assert.equal(sanitizeRichHtml(undefined), "");
});

test("output matches the browser's own serialization of the editor", () => {
  // What the WYSIWYG emits must come back byte-for-byte, or an untouched note
  // would look edited.
  const fromEditor =
    '<p>Arrive by 9</p><div>Bring&nbsp;water<br></div><ul><li><b>Shoes</b></li></ul>' +
    '<p><img src="data:image/jpeg;base64,/9j/4AAQ"></p>';
  assert.equal(sanitizeRichHtml(fromEditor), fromEditor);
  assert.equal(sanitizeRichHtml(sanitizeRichHtml(fromEditor)), fromEditor);
});

test("attribute values can't break out of their quotes", () => {
  const html = sanitizeRichHtml('<a href="https://x.test/?q=&quot;><script>alert(1)</script>">x</a>');
  assert.doesNotMatch(html, /<script/i);
});

test("email HTML keeps structure and drops fonts, colours and images", () => {
  const html =
    '<div style="font-family: Arial; color: red" class="x">Hi <b>Sam</b>,</div>' +
    '<h2>Details</h2>' +
    '<ul><li><span style="font-size: 20px">Rafting</span></li></ul>' +
    '<p><font face="Comic Sans">Odd font</font> <img src="https://x/y.png"></p>' +
    '<table><tr><td>cell</td></tr></table>';
  assert.equal(
    sanitizeEmailHtml(html),
    "<p>Hi <b>Sam</b>,</p><p>Details</p><ul><li>Rafting</li></ul><p>Odd font </p><p>cell</p>",
  );
});

test("email HTML keeps safe links only", () => {
  assert.equal(
    sanitizeEmailHtml('<a href="https://whitewater.org" target="_blank" style="color:blue">site</a>'),
    '<a href="https://whitewater.org">site</a>',
  );
  assert.equal(
    sanitizeEmailHtml('<a href="javascript:alert(1)">x</a> <a href="mailto:a@b.c">m</a>'),
    '<a>x</a> <a href="mailto:a@b.c">m</a>',
  );
});

test("email HTML removes scripts and empty paragraphs, keeps merge tags", () => {
  assert.equal(
    sanitizeEmailHtml("<script>alert(1)</script><p></p><p>Hi {{contact.first_name}}</p><p><br></p>"),
    "<p>Hi {{contact.first_name}}</p><p><br></p>",
  );
  assert.equal(sanitizeEmailHtml(""), "");
  assert.equal(sanitizeEmailHtml(null), "");
});

test("email HTML turns builder table cells into paragraphs", () => {
  assert.equal(
    sanitizeEmailHtml(
      "<table><tr><td><p>Hello</p><p>There</p></td><td>Side</td></tr></table>",
    ),
    "<p>Hello</p><p>There</p><p>Side</p>",
  );
});

test("email HTML unwraps single-paragraph list items and trailing breaks", () => {
  assert.equal(
    sanitizeEmailHtml(
      "<ul><li><p>One</p></li><li><p>A</p><p>B</p></li></ul><p>Best regards,<br></p><p><br></p>",
    ),
    "<ul><li>One</li><li><p>A</p><p>B</p></li></ul><p>Best regards,</p><p><br></p>",
  );
});

test("email HTML lifts a list out of the paragraph Chrome puts it in", () => {
  assert.equal(
    sanitizeEmailHtml("<p>Intro</p><p><ul><li><b>Second</b> line</li></ul></p>"),
    "<p>Intro</p><ul><li><b>Second</b> line</li></ul>",
  );
});

test("a past email keeps paragraphs, lists and links without spacer gaps", () => {
  assert.equal(
    messageDisplayHtml(
      sanitizeEmailHtml(
        '<div style="font-size:14px"><p style="margin:0">Hi <b>Cat</b>,</p><br /><p>&nbsp;</p><p>Reminders:</p><ul><li><p>Arrive on time</p></li></ul><br><p><a href="https://www.whitewater.org/a?b=1&amp;c=2">https://www.whitewater.org/a?b=1&amp;c=2</a> or <a href="https://x.org">our site</a></p></div>',
      ),
    ),
    '<p>Hi <b>Cat</b>,</p><p>Reminders:</p><ul><li>Arrive on time</li></ul><p><a href="https://www.whitewater.org/a?b=1&amp;c=2" title="https://www.whitewater.org/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">whitewater.org</a> or <a href="https://x.org" title="https://x.org" target="_blank" rel="noopener noreferrer">our site</a></p>',
  );
});

test("a past email can't carry scripts or script links", () => {
  const html = messageDisplayHtml(
    sanitizeEmailHtml('<p onclick="x()">Hi<img src=x onerror=x()><script>x()</script> <a href="javascript:x()">go</a></p>'),
  );
  assert.equal(html, "<p>Hi <a>go</a></p>");
});
