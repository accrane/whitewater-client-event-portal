import "server-only";

import { headers } from "next/headers";

import {
  bucketsFor,
  getClientIp,
  isBlockedBeforeAttempt,
  isMissingRateLimitSchema,
  isOverLimitAfterHit,
  type RateLimitBucket,
  type RateLimitCount,
  type RateLimitPolicy,
  type RateLimitSubject,
} from "@/lib/security/rate-limit-rules";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/server";

// Sign-in and password-reset throttle, shared by every Vercel instance via
// the rate_limit_counters table (migration 20261218100000_rate_limits).
// Fails open: if the table or functions are missing (code deployed before
// the migration) or the database errors, the attempt is allowed and a
// warning goes to the server log. It only blocks when a limit is truly
// exceeded. Logs never include the email or IP.

export async function rateLimitSubject(email: string | null): Promise<RateLimitSubject> {
  return { email, ip: getClientIp(await headers()) };
}

// Read-only check before an attempt: true when the caller is already over a
// limit. Used before checking a password, so a blocked caller can't keep
// guessing.
export async function isRateLimited(
  policy: RateLimitPolicy,
  subject: RateLimitSubject,
): Promise<boolean> {
  const buckets = bucketsFor(policy, subject);
  const counts = await callHit(policy, buckets, false);
  return counts ? isBlockedBeforeAttempt(buckets, counts) : false;
}

// Counts one attempt and says whether it went over a limit.
export async function recordRateLimitedAttempt(
  policy: RateLimitPolicy,
  subject: RateLimitSubject,
): Promise<boolean> {
  const buckets = bucketsFor(policy, subject);
  const counts = await callHit(policy, buckets, true);
  return counts ? isOverLimitAfterHit(buckets, counts) : false;
}

// Forgets the email's counter (a successful sign-in). The IP counter stays.
export async function clearRateLimitForEmail(
  policy: RateLimitPolicy,
  email: string,
): Promise<void> {
  const buckets = bucketsFor(policy, { email, ip: null }).map((b) => b.bucket);
  if (buckets.length === 0) return;
  try {
    const supabase = createServiceRoleSupabaseClient();
    const { error } = await supabase.rpc("rate_limit_clear", { p_buckets: buckets });
    if (error) warn(policy, "clear", error);
  } catch (error) {
    warn(policy, "clear", error);
  }
}

async function callHit(
  policy: RateLimitPolicy,
  buckets: RateLimitBucket[],
  increment: boolean,
): Promise<RateLimitCount[] | null> {
  if (buckets.length === 0) return [];
  try {
    const supabase = createServiceRoleSupabaseClient();
    const { data, error } = await supabase.rpc("rate_limit_hit", {
      p_buckets: buckets.map((b) => b.bucket),
      p_window_seconds: policy.windowSeconds,
      p_increment: increment,
    });
    if (error) {
      warn(policy, increment ? "count" : "check", error);
      return null;
    }
    return (data ?? []).map((row) => ({ bucket: row.bucket, hits: row.hits }));
  } catch (error) {
    warn(policy, increment ? "count" : "check", error);
    return null;
  }
}

function warn(policy: RateLimitPolicy, step: string, error: unknown) {
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  const reason = isMissingRateLimitSchema({ code })
    ? "rate_limit tables/functions missing (apply migration 20261218100000_rate_limits)"
    : error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error
        ? String((error as { message?: unknown }).message)
        : String(error);
  console.warn(`Rate limit ${policy.name} ${step} skipped (allowing): ${reason}`);
}
