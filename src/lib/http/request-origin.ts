// Where the portal lives, and whether a browser request came from it.
// Pure (no Next imports) so src/proxy.ts and server actions share it.
// Tests: tests/http/request-origin.test.mjs.

type PortalOriginEnv = {
  PORTAL_BASE_URL?: string;
  VERCEL_PROJECT_PRODUCTION_URL?: string;
};

// The portal's own origin, for links in emails (password reset) and for the
// API same-origin check. PORTAL_BASE_URL wins; on Vercel without it, the
// project's production domain (Vercel sets it, unlike the Host header a
// caller controls); locally, http://localhost:3000.
export function resolvePortalOrigin(env: PortalOriginEnv): string {
  const configured = toOrigin(env.PORTAL_BASE_URL);
  if (configured) return configured;

  const vercelHost = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const vercel = vercelHost ? toOrigin(`https://${vercelHost}`) : null;
  if (vercel) return vercel;

  return "http://localhost:3000";
}

export function getPortalOrigin(): string {
  return resolvePortalOrigin({
    PORTAL_BASE_URL: process.env.PORTAL_BASE_URL,
    VERCEL_PROJECT_PRODUCTION_URL: process.env.VERCEL_PROJECT_PRODUCTION_URL,
  });
}

// API routes that other companies' servers call (no browser, no session):
// the GHL workflow webhooks and PandaDoc's webhook. They authenticate with a
// shared secret or signature, so the Origin check doesn't apply to them.
const SERVER_TO_SERVER_API_PATHS = new Set([
  "/api/ghl/opportunities/inquiry",
  "/api/ghl/replies",
  "/api/ghl/events/create-draft",
  "/api/pandadoc/webhook",
]);

export function isServerToServerApiPath(pathname: string): boolean {
  return SERVER_TO_SERVER_API_PATHS.has(pathname.replace(/\/+$/, ""));
}

// Browsers send Origin on every cross-site request that could change data
// (and on same-origin POSTs). No Origin means no browser cross-site request
// (curl, a server, a same-origin GET), so it passes; a present Origin must be
// one of the portal's own. "null" (sandboxed frames, some redirects) fails.
export function isAllowedRequestOrigin(
  originHeader: string | null | undefined,
  allowedOrigins: Array<string | null | undefined>,
): boolean {
  if (originHeader === null || originHeader === undefined) return true;
  const origin = toOrigin(originHeader);
  if (!origin) return false;
  return allowedOrigins.some((allowed) => toOrigin(allowed) === origin);
}

function toOrigin(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === "null") return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}
