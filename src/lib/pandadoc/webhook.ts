import { createHmac, timingSafeEqual } from "node:crypto";

// The PandaDoc webhook's decisions, kept free of config and Supabase so they
// are tested directly (tests/pandadoc/webhook.test.mjs). The route is
// src/app/api/pandadoc/webhook/route.ts.

// PandaDoc signs each delivery with HMAC-SHA256 over the raw body using the
// webhook's shared key, and passes the hex digest as a `signature` query
// parameter. Compared in constant time; no key or no signature never matches.
export function pandaDocSignatureMatches(
  rawBody: string,
  signature: string | null,
  key: string | null | undefined,
): boolean {
  if (!key || !signature) return false;

  const expected = Buffer.from(
    createHmac("sha256", key).update(rawBody).digest("hex"),
  );
  const provided = Buffer.from(signature.trim().toLowerCase());
  // Byte lengths, not string lengths: a non-ASCII signature of the right
  // string length would make timingSafeEqual throw.
  if (expected.length !== provided.length) return false;

  return timingSafeEqual(expected, provided);
}

// Each delivery is an array of events (a single object is accepted too).
// Only the document ids are used, once each: every document is re-read from
// the PandaDoc API, so the payload's status is never trusted.
export function webhookDocumentIds(payload: unknown): string[] {
  const events = Array.isArray(payload) ? payload : [payload];
  const documentIds = new Set<string>();
  for (const raw of events) {
    if (!raw || typeof raw !== "object") continue;
    const data = (raw as { data?: { id?: unknown } }).data;
    if (data && typeof data.id === "string" && data.id) {
      documentIds.add(data.id);
    }
  }
  return [...documentIds];
}

// A document that failed to process answers 500 so PandaDoc delivers it
// again (re-syncing is safe: the app re-reads the document either way).
export function webhookResponseStatus(results: Record<string, string>): 200 | 500 {
  return Object.values(results).includes("error") ? 500 : 200;
}
