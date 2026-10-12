import assert from "node:assert/strict";
import test from "node:test";

import {
  PORTAL_CARDS,
  isPortalCardKey,
  normalizeHiddenPortalCards,
} from "../../src/lib/portal-cards.ts";

test("nothing is hidden when the stored value is missing or not a list", () => {
  assert.deepEqual(normalizeHiddenPortalCards(undefined), []);
  assert.deepEqual(normalizeHiddenPortalCards(null), []);
  assert.deepEqual(normalizeHiddenPortalCards("contracts"), []);
});

test("unknown keys are dropped and known ones come back once, in card order", () => {
  assert.deepEqual(
    normalizeHiddenPortalCards(["vendors", "nope", "contracts", "vendors", 7]),
    ["contracts", "vendors"],
  );
});

test("every card can be hidden", () => {
  const all = PORTAL_CARDS.map((card) => card.key);
  assert.deepEqual(normalizeHiddenPortalCards([...all].reverse()), all);
});

test("isPortalCardKey only accepts listed cards", () => {
  assert.equal(isPortalCardKey("checklist"), true);
  assert.equal(isPortalCardKey("hero"), false);
});
