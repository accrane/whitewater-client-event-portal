import assert from "node:assert/strict";
import test from "node:test";

import {
  isAllowedRequestOrigin,
  isServerToServerApiPath,
  resolvePortalOrigin,
} from "../../src/lib/http/request-origin.ts";

test("resolvePortalOrigin uses PORTAL_BASE_URL, then Vercel's production domain, then localhost", () => {
  assert.equal(
    resolvePortalOrigin({ PORTAL_BASE_URL: "https://groupsales.whitewater.org/" }),
    "https://groupsales.whitewater.org",
  );
  assert.equal(
    resolvePortalOrigin({
      PORTAL_BASE_URL: "",
      VERCEL_PROJECT_PRODUCTION_URL: "groupsales.whitewater.org",
    }),
    "https://groupsales.whitewater.org",
  );
  assert.equal(resolvePortalOrigin({}), "http://localhost:3000");
  assert.equal(resolvePortalOrigin({ PORTAL_BASE_URL: "not a url" }), "http://localhost:3000");
});

test("requests without an Origin header pass (servers, same-origin GETs)", () => {
  assert.equal(isAllowedRequestOrigin(null, ["https://groupsales.whitewater.org"]), true);
  assert.equal(isAllowedRequestOrigin(undefined, []), true);
});

test("only the portal's own origins pass; other sites, subdomains and 'null' fail", () => {
  const allowed = ["https://groupsales.whitewater.org", "http://localhost:3000"];
  assert.equal(isAllowedRequestOrigin("https://groupsales.whitewater.org", allowed), true);
  assert.equal(isAllowedRequestOrigin("http://localhost:3000", allowed), true);
  assert.equal(isAllowedRequestOrigin("https://www.whitewater.org", allowed), false);
  assert.equal(isAllowedRequestOrigin("https://groupsales.whitewater.org.evil.test", allowed), false);
  assert.equal(isAllowedRequestOrigin("http://groupsales.whitewater.org", allowed), false);
  assert.equal(isAllowedRequestOrigin("null", allowed), false);
  assert.equal(isAllowedRequestOrigin("", allowed), false);
});

test("the GHL and PandaDoc webhooks are exempt; staff routes are not", () => {
  assert.equal(isServerToServerApiPath("/api/ghl/opportunities/inquiry"), true);
  assert.equal(isServerToServerApiPath("/api/ghl/replies/"), true);
  assert.equal(isServerToServerApiPath("/api/ghl/events/create-draft"), true);
  assert.equal(isServerToServerApiPath("/api/pandadoc/webhook"), true);
  assert.equal(isServerToServerApiPath("/api/ghl/opportunities/abc/stage"), false);
  assert.equal(isServerToServerApiPath("/api/calendar/reservations"), false);
});
