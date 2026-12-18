import {
  syncEventContracts,
  syncProposalLinksFromContracts,
} from "@/lib/admin/contracts";
import {
  EVENT_REFRESH_MIN_AGE_MS,
  rowsFingerprint,
  syncedRecently,
} from "@/lib/admin/event-refresh-rules";
import { syncEventFromGhl } from "@/lib/ghl/event-sync";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

// The event pages (Details, Contracts, Steps) render straight from the
// database. This brings the event up to date from GoHighLevel (the live
// opportunity) and PandaDoc (its open contracts) afterwards: the browser
// calls it once the page is showing (/api/admin/events/[eventId]/refresh)
// and reloads the page only if something changed. An event synced from GHL
// in the last two minutes (by a view or a GHL webhook) skips the GHL read,
// and contracts re-read in that time are skipped too, so moving between an
// event's tabs does no vendor work. Never throws.
export async function refreshEventFromVendors(
  eventId: string,
): Promise<{ changed: boolean }> {
  const before = await readEventState(eventId);
  if (!before) return { changed: false };

  const skipGhl = syncedRecently(before.lastSyncedAt, Date.now());
  await Promise.all([
    skipGhl
      ? null
      : syncEventFromGhl(eventId).catch((error) =>
          console.error("Event GHL refresh failed", eventId, error),
        ),
    syncEventContracts(eventId, { minAgeMs: EVENT_REFRESH_MIN_AGE_MS }).catch(
      (error) => console.error("Event contract refresh failed", eventId, error),
    ),
  ]);
  // After both: the GHL refresh can put an older proposal link back in the
  // snapshot, and signed proposals aren't re-synced above, so a failed
  // write for one would otherwise never retry. Cheap when nothing changed.
  await syncProposalLinksFromContracts(eventId).catch((error) =>
    console.error("Proposal link sync failed", eventId, error),
  );

  const after = await readEventState(eventId);
  return { changed: Boolean(after && after.fingerprint !== before.fingerprint) };
}

async function readEventState(
  eventId: string,
): Promise<{ lastSyncedAt: string | null; fingerprint: string } | null> {
  try {
    const supabase = createServiceRoleSupabaseClient();
    const [{ data: event, error }, { data: contracts, error: contractsError }] =
      await Promise.all([
        supabase.from("events").select("*").eq("id", eventId).maybeSingle(),
        supabase
          .from("event_contracts")
          .select("*")
          .eq("event_id", eventId)
          .order("id"),
      ]);
    if (error || contractsError || !event) return null;
    return {
      lastSyncedAt: (event as { last_synced_at: string | null }).last_synced_at,
      fingerprint: rowsFingerprint([event, ...(contracts ?? [])]),
    };
  } catch (error) {
    console.error("Unable to read event for refresh", eventId, error);
    return null;
  }
}
