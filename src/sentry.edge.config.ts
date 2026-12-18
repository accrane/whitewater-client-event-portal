import * as Sentry from "@sentry/nextjs";
import { SENTRY_DATA_COLLECTION, scrubSentryEvent, sentryEnvironment, sentryTracesSampleRate } from "@/lib/observability/sentry-scrub";

const dsn = process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN;

Sentry.init({
  dsn,
  enabled: Boolean(dsn),
  environment: sentryEnvironment(),
  dataCollection: SENTRY_DATA_COLLECTION,
  tracesSampleRate: sentryTracesSampleRate(),
  beforeSend: (event) => scrubSentryEvent(event),
  beforeSendSpan: (span) => scrubSentryEvent(span),
  beforeSendLog: (log) => scrubSentryEvent(log),
});
