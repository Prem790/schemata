// Browser error tracking (Sentry), only when a DSN was set at build time. Sentry's code is downloaded only when the
// first error happens, so pages without errors (nearly all of them) never pay for it. Errors are kept until it's
// ready, then sent. Errors only: no performance tracing, no session replays, no IP addresses or cookies.
import { scrubEvent } from "@/lib/scrub";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn && typeof window !== "undefined") {
  const pending: unknown[] = [];
  let sentry: typeof import("@sentry/nextjs") | null = null;
  let loading = false;

  const report = (err: unknown) => {
    if (sentry) return void sentry.captureException(err);
    pending.push(err);
    if (loading) return;
    loading = true;
    import("@sentry/nextjs")
      .then((Sentry) => {
        Sentry.init({
          dsn,
          environment: process.env.NODE_ENV,
          tracesSampleRate: 0,
          beforeSend: (event) => scrubEvent(event),
          dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [] },
          // Its own handlers would see only later errors; ours below report every one exactly once.
          integrations: (defaults) => defaults.filter((i) => i.name !== "GlobalHandlers"),
          // Noise from browsers and extensions, not from Schemata.
          ignoreErrors: ["ResizeObserver loop", "Non-Error promise rejection captured", "Load failed", "Failed to fetch"],
          denyUrls: [/^chrome-extension:\/\//, /^moz-extension:\/\//, /^safari-(web-)?extension:\/\//],
        });
        sentry = Sentry;
        for (const err of pending.splice(0)) Sentry.captureException(err);
      })
      .catch(() => {});
  };

  window.addEventListener("error", (e) => {
    // "Script error." comes from other sites' scripts, with no details to act on.
    if (!e.error && /^Script error\.?$/.test(e.message)) return;
    report(e.error ?? new Error(e.message));
  });
  window.addEventListener("unhandledrejection", (e) => report(e.reason));
}

