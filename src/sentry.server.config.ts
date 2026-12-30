import * as Sentry from "@sentry/nextjs";
import { SENTRY_DATA_COLLECTION, scrubSentryEvent, sentryEnabled, sentryEnvironment, sentryTracesSampleRate } from "@/lib/observability/sentry-scrub";

const dsn = process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN;

Sentry.init({
  dsn,
  // Off without a DSN, and always off in local dev and tests.
  enabled: sentryEnabled(dsn),
  environment: sentryEnvironment(),
  dataCollection: SENTRY_DATA_COLLECTION,
  tracesSampleRate: sentryTracesSampleRate(),
  integrations: [Sentry.serveTunnelIntegration()],
  beforeSend: (event) => scrubSentryEvent(event),
  beforeSendSpan: (span) => scrubSentryEvent(span),
  beforeSendLog: (log) => scrubSentryEvent(log),
  beforeBreadcrumb: (crumb) => scrubSentryEvent({ breadcrumbs: [crumb] }).breadcrumbs![0],
});
