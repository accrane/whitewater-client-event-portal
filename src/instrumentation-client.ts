import * as Sentry from "@sentry/nextjs";
import { SENTRY_DATA_COLLECTION, scrubSentryEvent, sentryEnabled, sentryEnvironment, sentryTracesSampleRate } from "@/lib/observability/sentry-scrub";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

Sentry.init({
  dsn,
  enabled: sentryEnabled(dsn),
  environment: sentryEnvironment(),
  dataCollection: SENTRY_DATA_COLLECTION,
  tracesSampleRate: sentryTracesSampleRate(),
  // Sent through our own server so ad blockers don't drop it.
  tunnel: true,
  beforeSend: (event) => scrubSentryEvent(event),
  beforeSendSpan: (span) => scrubSentryEvent(span),
  beforeSendLog: (log) => scrubSentryEvent(log),
  beforeBreadcrumb: (crumb) => scrubSentryEvent({ breadcrumbs: [crumb] }).breadcrumbs![0],
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
