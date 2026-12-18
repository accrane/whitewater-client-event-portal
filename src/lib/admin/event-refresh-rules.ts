// Rules for refreshing an event page from GoHighLevel and PandaDoc after it
// has been shown (event-refresh.ts). Import-free so the tests can run them.

// An event synced from GHL this recently isn't synced again on view, so
// switching between an event's tabs does no vendor work.
export const EVENT_REFRESH_MIN_AGE_MS = 2 * 60 * 1000;

export function syncedRecently(
  lastSyncedAt: string | null | undefined,
  nowMs: number,
  minAgeMs: number = EVENT_REFRESH_MIN_AGE_MS,
): boolean {
  if (!lastSyncedAt) return false;
  const syncedMs = Date.parse(lastSyncedAt);
  if (Number.isNaN(syncedMs)) return false;
  // A clock skewed into the future still counts as recent, not forever.
  return nowMs - syncedMs < minAgeMs && syncedMs - nowMs < minAgeMs;
}

// Columns that change on every sync without changing what the page shows.
const VOLATILE_KEYS = new Set([
  "updated_at",
  "last_synced_at",
  "last_sync_status",
  "last_sync_error",
]);

// A stable text form of rows (keys sorted, volatile columns dropped), so a
// before/after comparison says whether a refresh changed anything the page
// shows.
export function rowsFingerprint(rows: readonly unknown[]): string {
  return JSON.stringify(rows.map((row) => normalize(row, true)));
}

function normalize(value: unknown, topLevel: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => normalize(item, false));
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !(topLevel && VOLATILE_KEYS.has(key)))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => [key, normalize(item, false)]);
    return Object.fromEntries(entries);
  }
  return value;
}
