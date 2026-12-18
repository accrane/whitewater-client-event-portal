import assert from "node:assert/strict";
import test from "node:test";

import {
  LOGIN_POLICY,
  PASSWORD_RESET_POLICY,
  bucketsFor,
  getClientIp,
  isBlockedBeforeAttempt,
  isMissingRateLimitSchema,
  isOverLimitAfterHit,
  rateLimitBucket,
} from "../../src/lib/security/rate-limit-rules.ts";

const headers = (values) => ({
  get: (name) => values[name.toLowerCase()] ?? null,
});

test("the limits match the audit: 5/20 sign-ins per 15 min, 3/10 resets per hour", () => {
  assert.deepEqual(
    [LOGIN_POLICY.perEmail, LOGIN_POLICY.perIp, LOGIN_POLICY.windowSeconds],
    [5, 20, 900],
  );
  assert.deepEqual(
    [
      PASSWORD_RESET_POLICY.perEmail,
      PASSWORD_RESET_POLICY.perIp,
      PASSWORD_RESET_POLICY.windowSeconds,
    ],
    [3, 10, 3600],
  );
});

test("getClientIp prefers Vercel's header, then the first x-forwarded-for entry", () => {
  assert.equal(
    getClientIp(
      headers({
        "x-vercel-forwarded-for": "203.0.113.9",
        "x-forwarded-for": "198.51.100.1, 10.0.0.1",
      }),
    ),
    "203.0.113.9",
  );
  assert.equal(
    getClientIp(headers({ "x-forwarded-for": " 198.51.100.1 , 10.0.0.1" })),
    "198.51.100.1",
  );
  assert.equal(getClientIp(headers({ "x-real-ip": "192.0.2.4" })), "192.0.2.4");
  assert.equal(getClientIp(headers({})), null);
});

test("bucket names hash the email (case-insensitive) and never contain it", () => {
  const a = rateLimitBucket(LOGIN_POLICY, "email", " Pat@Example.com ");
  const b = rateLimitBucket(LOGIN_POLICY, "email", "pat@example.com");
  assert.equal(a, b);
  assert.match(a, /^login:email:[0-9a-f]{64}$/);
  assert.ok(!a.includes("example"));
  assert.notEqual(a, rateLimitBucket(PASSWORD_RESET_POLICY, "email", "pat@example.com"));
});

test("bucketsFor skips a missing email or IP", () => {
  assert.equal(bucketsFor(LOGIN_POLICY, { email: "a@b.co", ip: "1.2.3.4" }).length, 2);
  const emailOnly = bucketsFor(LOGIN_POLICY, { email: "a@b.co", ip: null });
  assert.equal(emailOnly.length, 1);
  assert.equal(emailOnly[0].limit, 5);
  const ipOnly = bucketsFor(LOGIN_POLICY, { email: "  ", ip: "1.2.3.4" });
  assert.equal(ipOnly.length, 1);
  assert.equal(ipOnly[0].limit, 20);
});

test("before an attempt: blocked once a bucket has used its whole allowance", () => {
  const buckets = bucketsFor(LOGIN_POLICY, { email: "a@b.co", ip: "1.2.3.4" });
  const [email, ip] = buckets.map((b) => b.bucket);
  assert.equal(isBlockedBeforeAttempt(buckets, []), false);
  assert.equal(isBlockedBeforeAttempt(buckets, [{ bucket: email, hits: 4 }]), false);
  assert.equal(isBlockedBeforeAttempt(buckets, [{ bucket: email, hits: 5 }]), true);
  assert.equal(isBlockedBeforeAttempt(buckets, [{ bucket: ip, hits: 19 }]), false);
  assert.equal(isBlockedBeforeAttempt(buckets, [{ bucket: ip, hits: 20 }]), true);
});

test("after counting an attempt: the limit-th is allowed, the next is not", () => {
  const buckets = bucketsFor(PASSWORD_RESET_POLICY, { email: "a@b.co", ip: "1.2.3.4" });
  const [email, ip] = buckets.map((b) => b.bucket);
  assert.equal(
    isOverLimitAfterHit(buckets, [
      { bucket: email, hits: 3 },
      { bucket: ip, hits: 10 },
    ]),
    false,
  );
  assert.equal(isOverLimitAfterHit(buckets, [{ bucket: email, hits: 4 }]), true);
  assert.equal(isOverLimitAfterHit(buckets, [{ bucket: ip, hits: 11 }]), true);
});

test("a missing table or function is recognised (the throttle then allows)", () => {
  assert.equal(isMissingRateLimitSchema({ code: "PGRST202" }), true);
  assert.equal(isMissingRateLimitSchema({ code: "42P01" }), true);
  assert.equal(isMissingRateLimitSchema({ code: "23505" }), false);
  assert.equal(isMissingRateLimitSchema(null), false);
});
