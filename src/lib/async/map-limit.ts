// Runs `task` over `items` with at most `concurrency` in flight, in order of
// the list. With `deadlineMs` (an absolute time from `now()`), no new item
// starts once the deadline has passed; items already running finish. Items
// that never started are counted in `skipped`. A task that throws is
// recorded as a failure, never rethrown. Import-free for the tests.

export type MapLimitResult<R> = {
  results: ({ ok: true; value: R } | { ok: false; error: unknown } | null)[];
  started: number;
  skipped: number;
};

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  task: (item: T, index: number) => Promise<R>,
  options: { deadlineMs?: number; now?: () => number } = {},
): Promise<MapLimitResult<R>> {
  const now = options.now ?? Date.now;
  const limit = Math.max(1, Math.floor(concurrency));
  const results: MapLimitResult<R>["results"] = items.map(() => null);
  let next = 0;
  let started = 0;

  const worker = async () => {
    while (next < items.length) {
      if (options.deadlineMs !== undefined && now() >= options.deadlineMs) return;
      const index = next++;
      started += 1;
      try {
        results[index] = { ok: true, value: await task(items[index], index) };
      } catch (error) {
        results[index] = { ok: false, error };
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  return { results, started, skipped: items.length - started };
}
