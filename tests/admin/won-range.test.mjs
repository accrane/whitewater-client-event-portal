import assert from "node:assert/strict";
import test from "node:test";

import {
  filterWonRows,
  resolveWonRange,
  subtractMonths,
} from "../../src/lib/admin/won-range.ts";

test("subtractMonths clamps to the end of a shorter month", () => {
  assert.equal(subtractMonths("2026-12-18", 12), "2025-12-18");
  assert.equal(subtractMonths("2026-12-18", 6), "2026-06-18");
  assert.equal(subtractMonths("2026-03-31", 1), "2026-02-28");
  assert.equal(subtractMonths("2028-03-31", 1), "2028-02-29");
  assert.equal(subtractMonths("2026-01-15", 1), "2025-12-15");
});

test("resolveWonRange defaults to the past year", () => {
  assert.deepEqual(resolveWonRange({}, "2026-12-18"), {
    quickKey: "1y",
    from: "2025-12-18",
    to: null,
  });
  assert.deepEqual(resolveWonRange({ range: "bogus" }, "2026-12-18"), {
    quickKey: "1y",
    from: "2025-12-18",
    to: null,
  });
});

test("resolveWonRange: all time, six months, and custom dates win", () => {
  assert.deepEqual(resolveWonRange({ range: "all" }, "2026-12-18"), {
    quickKey: "all",
    from: null,
    to: null,
  });
  assert.equal(resolveWonRange({ range: "6m" }, "2026-12-18").from, "2026-06-18");
  assert.deepEqual(
    resolveWonRange({ range: "6m", from: "2026-01-01", to: "nope" }, "2026-12-18"),
    { quickKey: null, from: "2026-01-01", to: null },
  );
});

test("filterWonRows keeps the range, newest first, undated last without a range", () => {
  const rows = [
    { id: "a", eventDate: "2026-02-01" },
    { id: "b", eventDate: null },
    { id: "c", eventDate: "2026-11-01" },
    { id: "d", eventDate: "2025-01-01" },
  ];
  assert.deepEqual(
    filterWonRows(rows, { from: null, to: null }).map((row) => row.id),
    ["c", "a", "d", "b"],
  );
  assert.deepEqual(
    filterWonRows(rows, { from: "2026-01-01", to: "2026-06-30" }).map((row) => row.id),
    ["a"],
  );
  // The input is left alone.
  assert.equal(rows[0].id, "a");
});
