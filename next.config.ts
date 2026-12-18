import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";

// Security headers on every response. The CSP is deliberately narrow:
// it blocks framing by other sites (clickjacking), plugins, <base> hijacks
// and forms posting off-site, without restricting scripts/styles (Next's
// inline bootstrap would need nonces for that). The client portal still
// embeds PandaDoc's signer, which frame-ancestors doesn't affect.
const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value:
      "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
  // Camera, microphone and payment stay allowed: the PandaDoc signer
  // iframe on the client portal asks for camera/microphone (allow=...) and
  // may collect payment.
  { key: "Permissions-Policy", value: "geolocation=(), usb=(), serial=()" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Client links carry the access token in the path: keep them out of
      // search engines and out of Referer headers sent to other sites.
      {
        source: "/e/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
  // No next/image in the app: turn the optimizer endpoint off entirely.
  images: { unoptimized: true },
  turbopack: {
    root: __dirname,
  },
  // The Manual page reads docs/*.md at request time; make sure the files
  // travel with the deployed function.
  outputFileTracingIncludes: {
    "/admin/manual/[[...slug]]": ["./docs/*.md"],
  },
  experimental: {
    serverActions: {
      // Schedule tile notes embed inline images as data URLs.
      bodySizeLimit: "8mb",
    },
  },
};

// Source maps upload only when SENTRY_AUTH_TOKEN is set (Vercel builds), so
// stack traces in Sentry point at our real code. Local builds skip it.
export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  silent: !process.env.CI,
  widenClientFileUpload: true,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
  telemetry: false,
});
