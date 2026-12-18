"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "4rem 1.5rem", textAlign: "center", color: "#0f172a" }}>
        <title>Something went wrong</title>
        <h1 style={{ fontSize: "1.5rem", fontWeight: 600 }}>Something went wrong.</h1>
        <p style={{ color: "#475569", marginTop: "0.75rem" }}>
          The error has been reported. Try again, or come back in a few minutes.
        </p>
        <button
          type="button"
          onClick={() => retry()}
          style={{ marginTop: "1.5rem", padding: "0.6rem 1.2rem", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", cursor: "pointer" }}
        >
          Try again
        </button>
      </body>
    </html>
  );
}
