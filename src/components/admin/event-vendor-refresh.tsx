"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

// Event pages render from the database straight away; this asks the server
// to bring the event up to date from GoHighLevel and PandaDoc once the page
// is showing (src/lib/admin/event-refresh.ts) and reloads the page's data
// only if something changed. Shows a small note while it checks.
export function EventVendorRefresh({ eventId }: { eventId: string }) {
  const router = useRouter();
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const start = setTimeout(() => setChecking(true), 0);
    fetch(`/api/admin/events/${encodeURIComponent(eventId)}/refresh`, {
      method: "POST",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return;
        const result = (await response.json()) as { changed?: boolean };
        if (result.changed && !controller.signal.aborted) router.refresh();
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setChecking(false);
      });
    return () => {
      clearTimeout(start);
      controller.abort();
    };
  }, [eventId, router]);

  if (!checking) return null;
  return (
    <p
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 left-4 z-40 rounded-full border border-slate-200 bg-white/95 px-3 py-1.5 text-xs text-slate-500 shadow-sm"
    >
      Checking GoHighLevel and PandaDoc for updates…
    </p>
  );
}
