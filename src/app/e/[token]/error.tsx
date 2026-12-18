"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

import { ClientHero } from "@/components/client/client-hero";
import { Button } from "@/components/ui/button";

// Error boundary for the client portal (/e/[token] and its schedule page).
// Clients see a plain apology and a retry; nothing from the error or the
// URL (the portal token) is shown. The error goes to Sentry, whose scrubber
// strips /e/<token> from URLs.
export default function ClientPortalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8">
      <section className="mx-auto max-w-3xl overflow-hidden rounded-xl border border-slate-200 bg-white">
        <ClientHero
          description="Something went wrong loading your event page. Please try again in a moment. If it keeps happening, contact your event coordinator at the U.S. National Whitewater Center."
          eyebrow="Group Events"
          title="We couldn't load this page."
        />
        <div className="px-6 py-5 sm:px-8">
          <Button onClick={() => retry()}>Try again</Button>
        </div>
      </section>
    </main>
  );
}
