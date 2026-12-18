import assert from "node:assert/strict";
import test from "node:test";

import { selectAllRows } from "../../src/lib/supabase/select-all.ts";

function fakeTable(count, pageCap = Infinity) {
  const rows = Array.from({ length: count }, (_, index) => ({ id: index }));
  const calls = [];
  const fetchPage = async (from, to) => {
    calls.push([from, to]);
    const end = Math.min(to + 1, from + pageCap);
    return { data: rows.slice(from, end), error: null };
  };
  return { fetchPage, calls };
}

test("selectAllRows reads past the 1,000-row cap", async () => {
  const table = fakeTable(2_345);
  const rows = await selectAllRows(table.fetchPage);
  assert.equal(rows.length, 2_345);
  assert.equal(rows.at(-1).id, 2_344);
  assert.deepEqual(table.calls, [
    [0, 999],
    [1000, 1999],
    [2000, 2999],
  ]);
});

test("selectAllRows asks for one more page when the count is an exact multiple", async () => {
  const table = fakeTable(2_000);
  const rows = await selectAllRows(table.fetchPage);
  assert.equal(rows.length, 2_000);
  assert.equal(table.calls.length, 3);
});

test("selectAllRows honors the page size and the row ceiling", async () => {
  const table = fakeTable(50);
  assert.equal((await selectAllRows(table.fetchPage, { pageSize: 20 })).length, 50);
  const capped = fakeTable(50);
  assert.equal(
    (await selectAllRows(capped.fetchPage, { pageSize: 20, maxRows: 40 })).length,
    40,
  );
});

test("selectAllRows throws the query error", async () => {
  await assert.rejects(
    selectAllRows(async () => ({ data: null, error: { message: "permission denied" } })),
    /permission denied/,
  );
});
