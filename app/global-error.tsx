"use client";

import { useEffect } from "react";

// This page replaces the whole document, so app/globals.css isn't there. The colours are DESIGN.md's, by hand, and
// follow the system's theme.
const CSS = `
:root{color-scheme:light dark;--bg:#e9eef6;--text:#131924;--sub:#38445a;--main:#131924;--on-main:#e9ff45;--quiet:#d5deeb;--line:rgb(60 85 130/.1)}
@media (prefers-color-scheme:dark){:root{--bg:#0a0e15;--text:#edf1f8;--sub:#c6d0e0;--main:#e9ff45;--on-main:#14180a;--quiet:#243044;--line:rgb(165 190 230/.075)}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:linear-gradient(var(--line) 1px,transparent 1px) 0 0/64px 64px,linear-gradient(90deg,var(--line) 1px,transparent 1px) 0 0/64px 64px,var(--bg);color:var(--text);font:400 16px/1.5 system-ui,sans-serif}
main{padding:24px;max-width:34rem}
h1{margin:0;font-size:30px;line-height:36px;letter-spacing:-.025em}
p{margin:12px 0 24px;color:var(--sub)}
a,button{display:inline-flex;align-items:center;min-height:44px;margin-right:12px;padding:0 20px;border:0;border-radius:14px;font:600 15px system-ui,sans-serif;text-decoration:none;cursor:pointer;background:var(--quiet);color:var(--text)}
button{background:var(--main);color:var(--on-main)}
:focus-visible{outline:2px solid var(--main);outline-offset:2px}`;

/** Last-resort error page, for errors the rest of the app can't show. Reports the error to Sentry (if set up). */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) import("@sentry/nextjs").then((Sentry) => Sentry.captureException(error)).catch(() => {});
  }, [error]);
  return (
    <html lang="en">
      <head>
        <title>Something went wrong · Schemata</title>
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
      </head>
      <body>
        <main>
          <h1>Schemata didn&apos;t load</h1>
          <p>Something went wrong on our side. Try again, or go back to the homepage.</p>
          <button type="button" onClick={reset}>
            Try again
          </button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a href="/">Go to the homepage</a>
        </main>
      </body>
    </html>
  );
}
