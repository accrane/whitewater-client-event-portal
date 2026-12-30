import type { init } from "@sentry/nextjs";

type DataCollection = NonNullable<NonNullable<Parameters<typeof init>[0]>["dataCollection"]>;

// Shared by the server and browser Sentry setup. A client portal link
// (/e/<token>) is a password for that event, so it must never reach Sentry.

const PORTAL_TOKEN_PATTERN = /\/e\/[^/?#\s"']+/g;

export function scrubPortalTokens(value: string): string {
  return value.replace(PORTAL_TOKEN_PATTERN, "/e/[token]");
}

type ScrubbableEvent = {
  request?: { headers?: Record<string, string> };
};

export function scrubSentryEvent<T>(event: T): T {
  const e = event as ScrubbableEvent;

  const headers = e.request?.headers;
  if (headers) {
    for (const key of Object.keys(headers)) {
      const lower = key.toLowerCase();
      if (lower === "cookie" || lower === "authorization" || lower.includes("secret")) {
        delete headers[key];
      }
    }
  }
  // Tokens can turn up anywhere (messages, stack traces, console breadcrumbs
  // nested several levels deep), so every string in the event is checked.
  return scrubDeep(event, 0) as T;
}

function scrubDeep(value: unknown, depth: number): unknown {
  if (typeof value === "string") return scrubPortalTokens(value);
  if (depth > 12 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) value[i] = scrubDeep(value[i], depth + 1);
    return value;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) record[key] = scrubDeep(record[key], depth + 1);
  return record;
}

// Only built copies of the app report. `next dev` never does, even with a DSN
// in .env.local, so the Sentry list holds real errors only. NODE_ENV is used
// because Next writes it into the browser code too; Vercel's own variables
// may be missing there, which would switch production's browser errors off.
export function sentryEnabled(dsn: string | undefined): boolean {
  return Boolean(dsn) && process.env.NODE_ENV === "production";
}

export function sentryEnvironment(): string {
  return process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV ?? "development";
}

// What Sentry may collect. Client names, emails, phone numbers, contract
// details and request bodies stay out; we keep only what helps find the bug.
export const SENTRY_DATA_COLLECTION: DataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: { allow: ["user-agent", "content-type", "accept", "x-vercel-id"] },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};

// Share of page loads and requests timed for performance. 10% keeps us well
// inside Sentry's free plan; NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE overrides it.
export function sentryTracesSampleRate(): number {
  const rate = Number(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE);
  return Number.isFinite(rate) && rate >= 0 && rate <= 1 ? rate : 0.1;
}
