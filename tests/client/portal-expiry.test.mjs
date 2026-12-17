import assert from "node:assert/strict";
import test from "node:test";

import {
  isPortalLinkExpired,
  portalLinkExpiresAt,
} from "../../src/lib/client/portal-expiry.ts";

const base = {
  expired_at: null,
  public_expires_at: null,
  eventDate: null,
  eventEndDate: null,
};

test("a link with no event date never expires by date", () => {
  assert.equal(portalLinkExpiresAt(base), null);
  assert.equal(isPortalLinkExpired(base, new Date("2030-01-01T00:00:00Z")), false);
});

test("a one-day event's link works through 30 days after the event", () => {
  const event = { ...base, eventDate: "2026-12-01" };
  assert.equal(portalLinkExpiresAt(event), "2027-01-01T00:00:00.000Z");
  assert.equal(isPortalLinkExpired(event, new Date("2026-12-31T20:00:00Z")), false);
  assert.equal(isPortalLinkExpired(event, new Date("2027-01-01T00:00:00Z")), true);
});

test("a multi-day event counts from its last day", () => {
  const event = { ...base, eventDate: "2026-12-01", eventEndDate: "2026-12-03" };
  assert.equal(portalLinkExpiresAt(event), "2027-01-03T00:00:00.000Z");
});

test("expired_at and a past public_expires_at end the link early", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const future = { ...base, eventDate: "2027-06-01" };
  assert.equal(isPortalLinkExpired(future, now), false);
  assert.equal(isPortalLinkExpired({ ...future, expired_at: "2026-12-10T00:00:00Z" }, now), true);
  assert.equal(
    isPortalLinkExpired({ ...future, public_expires_at: "2026-12-16T00:00:00Z" }, now),
    true,
  );
  assert.equal(
    isPortalLinkExpired({ ...future, public_expires_at: "2027-12-16T00:00:00Z" }, now),
    false,
  );
});

test("a malformed date is ignored", () => {
  assert.equal(portalLinkExpiresAt({ ...base, eventDate: "Dec 1" }), null);
});
