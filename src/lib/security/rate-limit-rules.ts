import { createHash } from "node:crypto";

// Pure rules behind the sign-in and password-reset throttle (rate-limit.ts
// talks to the database). Tests: tests/security/rate-limit-rules.test.mjs.

export type RateLimitPolicy = {
  // Bucket name prefix, e.g. "login" → "login:email:<hash>".
  name: string;
  windowSeconds: number;
  perEmail: number;
  perIp: number;
};

// 5 wrong passwords per email and 20 per IP address in 15 minutes. A shared
// office connection gets the higher IP allowance.
export const LOGIN_POLICY: RateLimitPolicy = {
  name: "login",
  windowSeconds: 15 * 60,
  perEmail: 5,
  perIp: 20,
};

// 3 reset emails per address and 10 per IP address in an hour. Every
// request counts, whether or not an account exists, so the answer reveals
// nothing about which emails have accounts.
export const PASSWORD_RESET_POLICY: RateLimitPolicy = {
  name: "reset",
  windowSeconds: 60 * 60,
  perEmail: 3,
  perIp: 10,
};

export const TOO_MANY_ATTEMPTS_MESSAGE =
  "Too many attempts. Try again in a few minutes.";

type HeaderSource = { get(name: string): string | null };

// The caller's address. On Vercel, x-vercel-forwarded-for and
// x-forwarded-for are set by Vercel's edge (a client-sent value is
// overwritten), so the first entry is the real client. x-real-ip is a
// fallback for other hosts. Null when none is present (local scripts).
export function getClientIp(headers: HeaderSource): string | null {
  for (const name of ["x-vercel-forwarded-for", "x-forwarded-for", "x-real-ip"]) {
    const first = headers.get(name)?.split(",")[0]?.trim();
    if (first) return first;
  }
  return null;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

// Counter names carry a hash, not the email or IP itself.
export function rateLimitBucket(
  policy: RateLimitPolicy,
  kind: "email" | "ip",
  value: string,
): string {
  const key = kind === "email" ? normalizeEmail(value) : value.trim();
  const digest = createHash("sha256").update(key).digest("hex");
  return `${policy.name}:${kind}:${digest}`;
}

export type RateLimitSubject = { email: string | null; ip: string | null };

export type RateLimitBucket = { bucket: string; limit: number };

export function bucketsFor(
  policy: RateLimitPolicy,
  subject: RateLimitSubject,
): RateLimitBucket[] {
  const buckets: RateLimitBucket[] = [];
  if (subject.email && normalizeEmail(subject.email)) {
    buckets.push({
      bucket: rateLimitBucket(policy, "email", subject.email),
      limit: policy.perEmail,
    });
  }
  if (subject.ip && subject.ip.trim()) {
    buckets.push({
      bucket: rateLimitBucket(policy, "ip", subject.ip),
      limit: policy.perIp,
    });
  }
  return buckets;
}

export type RateLimitCount = { bucket: string; hits: number };

// Before an attempt (counts read, not incremented): blocked once any bucket
// has already used its whole allowance.
export function isBlockedBeforeAttempt(
  buckets: RateLimitBucket[],
  counts: RateLimitCount[],
): boolean {
  return buckets.some(
    ({ bucket, limit }) => hitsFor(counts, bucket) >= limit,
  );
}

// After counting this attempt: blocked when this attempt went over any
// bucket's allowance (the limit-th attempt itself is still allowed).
export function isOverLimitAfterHit(
  buckets: RateLimitBucket[],
  counts: RateLimitCount[],
): boolean {
  return buckets.some(({ bucket, limit }) => hitsFor(counts, bucket) > limit);
}

function hitsFor(counts: RateLimitCount[], bucket: string): number {
  return counts.find((row) => row.bucket === bucket)?.hits ?? 0;
}

// PostgREST error codes meaning the migration hasn't been applied yet:
// missing function (PGRST202 / 42883) or missing table (42P01 / PGRST205).
export function isMissingRateLimitSchema(
  error: { code?: string | null } | null | undefined,
): boolean {
  return ["PGRST202", "PGRST205", "42883", "42P01"].includes(error?.code ?? "");
}
