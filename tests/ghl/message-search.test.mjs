import assert from "node:assert/strict";
import test from "node:test";

import {
  findWordRanges,
  messageMatches,
  searchWords,
} from "../../src/lib/ghl/message-search.ts";

const message = { subject: "Re: Our picnic", body: "45 guests,\nBBQ buffet please" };

test("every word must appear, in any order and any case", () => {
  assert.ok(messageMatches(message, searchWords("bbq 45")));
  assert.ok(messageMatches(message, searchWords("PICNIC guest")));
  assert.ok(!messageMatches(message, searchWords("bbq parking")));
});

test("an empty search matches everything", () => {
  assert.deepEqual(searchWords("   "), []);
  assert.ok(messageMatches({ subject: null, body: "" }, []));
});

test("highlight ranges cover each occurrence", () => {
  assert.deepEqual(findWordRanges("BBQ and more bbq", ["bbq"]), [[0, 3], [13, 16]]);
  assert.deepEqual(findWordRanges("no match", ["bbq"]), []);
});

test("text whose lower case changes length isn't highlighted", () => {
  assert.deepEqual(findWordRanges("İ bbq", ["bbq"]), []);
});
