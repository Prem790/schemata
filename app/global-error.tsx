"use client";

import { useEffect } from "react";

/** Last-resort error page, for errors the rest of the app can't show. Reports the error to Sentry (if set up). */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) import("@sentry/nextjs").then((Sentry) => Sentry.captureException(error)).catch(() => {});
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100vh", margin: 0 }}>
        <main style={{ textAlign: "center", padding: 24 }}>
          <h1 style={{ fontSize: 20, fontWeight: 600 }}>Something went wrong</h1>
          <p style={{ color: "#71717a", marginTop: 8 }}>The error has been reported. Try again, or go back to the home page.</p>
          <p style={{ marginTop: 16, display: "flex", gap: 12, justifyContent: "center" }}>
            <button onClick={reset} style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #d4d4d8", background: "white", cursor: "pointer" }}>
              Try again
            </button>
            <a href="/" style={{ padding: "8px 14px", borderRadius: 8, background: "#18181b", color: "white", textDecoration: "none" }}>
              Home
            </a>
          </p>
        </main>
      </body>
    </html>
  );
}
