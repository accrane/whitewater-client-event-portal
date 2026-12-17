// When a client portal link stops working. Pure so it can be tested.
//
// A link expires PORTAL_LINK_GRACE_DAYS after the event's last day (the
// GHL-synced end date, or the event date for one-day events), so clients
// can still reach their contract and uploads right after the event, and a
// forwarded link doesn't work forever. `expired_at` (set by a manager reset
// or a manual expiry) and an explicit `public_expires_at` also end it.
// Events with no date never expire by date.

export const PORTAL_LINK_GRACE_DAYS = 30;

type ExpiryInput = {
  expired_at: string | null;
  public_expires_at: string | null;
  eventDate: string | null; // YYYY-MM-DD (venue day)
  eventEndDate: string | null; // YYYY-MM-DD, multi-day events
};

const isoDay = /^\d{4}-\d{2}-\d{2}$/;

// The first moment the link no longer works, as an ISO string, or null when
// it has no date-based expiry. The cut-off is midnight UTC on the day after
// the grace period, which is the evening before in Charlotte: close enough
// for a 30-day window.
export function portalLinkExpiresAt(input: ExpiryInput): string | null {
  const lastDay = [input.eventEndDate, input.eventDate].find(
    (value): value is string => typeof value === "string" && isoDay.test(value),
  );
  if (!lastDay) return null;
  const cutoff = new Date(`${lastDay}T00:00:00Z`);
  if (Number.isNaN(cutoff.getTime())) return null;
  cutoff.setUTCDate(cutoff.getUTCDate() + PORTAL_LINK_GRACE_DAYS + 1);
  return cutoff.toISOString();
}

export function isPortalLinkExpired(input: ExpiryInput, now = new Date()): boolean {
  if (input.expired_at) return true;
  const nowMs = now.getTime();
  if (input.public_expires_at) {
    const explicit = new Date(input.public_expires_at).getTime();
    if (Number.isFinite(explicit) && explicit < nowMs) return true;
  }
  const byDate = portalLinkExpiresAt(input);
  return byDate !== null && new Date(byDate).getTime() <= nowMs;
}
