import { test } from "node:test";
import assert from "node:assert/strict";
import { scrubPortalTokens, scrubSentryEvent, sentryEnabled } from "../../src/lib/observability/sentry-scrub.ts";

test("portal tokens are removed from paths and full URLs", () => {
  assert.equal(scrubPortalTokens("/e/abc123XYZ"), "/e/[token]");
  assert.equal(scrubPortalTokens("/e/abc123/schedule?x=1"), "/e/[token]/schedule?x=1");
  assert.equal(
    scrubPortalTokens("https://groupsales.whitewater.org/e/tok_9 failed"),
    "https://groupsales.whitewater.org/e/[token] failed",
  );
  assert.equal(scrubPortalTokens("/admin/events/123"), "/admin/events/123");
});

test("events lose tokens, cookies and auth headers", () => {
  const event = scrubSentryEvent({
    request: {
      url: "https://x.test/e/secret-token",
      headers: { Cookie: "a=b", Authorization: "Bearer t", "x-webhook-secret": "s", Referer: "https://x.test/e/secret-token", Accept: "*/*" },
    },
    transaction: "GET /e/secret-token",
    message: "boom /e/secret-token",
    exception: { values: [{ value: "at /e/secret-token/schedule" }] },
    breadcrumbs: [{ message: "nav /e/secret-token", data: { url: "/e/secret-token", n: 1 } }],
  });
  assert.equal(event.request.url, "https://x.test/e/[token]");
  assert.deepEqual(event.request.headers, { Referer: "https://x.test/e/[token]", Accept: "*/*" });
  assert.equal(event.transaction, "GET /e/[token]");
  assert.equal(event.message, "boom /e/[token]");
  assert.equal(event.exception.values[0].value, "at /e/[token]/schedule");
  assert.equal(event.breadcrumbs[0].message, "nav /e/[token]");
  assert.deepEqual(event.breadcrumbs[0].data, { url: "/e/[token]", n: 1 });
  assert.ok(!JSON.stringify(event).includes("secret-token"));
});

test("tokens nested deep in console breadcrumbs are removed", () => {
  const event = scrubSentryEvent({
    breadcrumbs: [{ category: "console", data: { arguments: ["x", { message: "boom /e/deep-tok", stack: "Error: /e/deep-tok\n at y" }] } }],
    contexts: { trace: { data: { "url.full": "https://a.test/e/deep-tok" } } },
  });
  assert.ok(!JSON.stringify(event).includes("deep-tok"));
});

test("only built copies of the app report, and only with a DSN", () => {
  const before = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.equal(sentryEnabled("https://key@sentry.test/1"), true);
    assert.equal(sentryEnabled(""), false);
    assert.equal(sentryEnabled(undefined), false);
    process.env.NODE_ENV = "development";
    assert.equal(sentryEnabled("https://key@sentry.test/1"), false);
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  }
});
