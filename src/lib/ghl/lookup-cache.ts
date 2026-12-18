import { unstable_cache } from "next/cache";
import { cache } from "react";

// Short-lived cache for GHL lookups that rarely change (location users, the
// pipeline and its stages, the custom-field index). Two layers:
// - React cache(): one call per request, however many components ask.
// - Next's data cache (unstable_cache, the API for apps without Cache
//   Components): shared across requests for `ttlSeconds`, then refreshed in
//   the background on the next read.
// `load` must THROW when GHL fails, so a failure is never cached; the
// wrapper turns a throw into `fallback` for the caller. Outside Next (the
// tsx scripts in scripts/) there is no data cache, so it calls `load`
// directly.

export class GhlLookupError extends Error {}

export const GHL_LOOKUP_TTL_SECONDS = 300;

export function cachedGhlLookup<T>(options: {
  key: string[];
  ttlSeconds?: number;
  load: () => Promise<T>;
  fallback: () => T;
  label: string;
}): () => Promise<T> {
  const { key, load, fallback, label } = options;
  const shared = unstable_cache(load, ["ghl-lookup", ...key], {
    revalidate: options.ttlSeconds ?? GHL_LOOKUP_TTL_SECONDS,
    tags: ["ghl-lookup"],
  });

  return cache(async (): Promise<T> => {
    try {
      return await shared();
    } catch (error) {
      if (isMissingDataCache(error)) {
        try {
          return await load();
        } catch (inner) {
          logLookupFailure(label, inner);
          return fallback();
        }
      }
      logLookupFailure(label, error);
      return fallback();
    }
  });
}

function isMissingDataCache(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes("incrementalCache missing in unstable_cache")
  );
}

function logLookupFailure(label: string, error: unknown) {
  console.error(
    `${label} failed`,
    error instanceof GhlLookupError ? error.message : error,
  );
}
