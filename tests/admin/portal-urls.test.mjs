import assert from "node:assert/strict";
import test from "node:test";

import { buildEventStepsUrl } from "../../src/lib/admin/portal-urls.ts";

test("the event's staff link is its Steps tab, whatever the base URL's trailing slash", () => {
  assert.equal(
    buildEventStepsUrl("https://groupsales.whitewater.org/", "abc-123"),
    "https://groupsales.whitewater.org/admin/events/abc-123/steps",
  );
  assert.equal(
    buildEventStepsUrl("https://groupsales.whitewater.org", "abc-123"),
    "https://groupsales.whitewater.org/admin/events/abc-123/steps",
  );
});
