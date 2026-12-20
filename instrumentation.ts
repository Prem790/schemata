import * as Sentry from "@sentry/nextjs";

/** Server start-up: error tracking for the Node.js server (Sentry, only when SENTRY_DSN is set). */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./sentry.server.config");
}

/** Errors thrown while rendering pages or handling API requests are sent to Sentry. */
export const onRequestError = Sentry.captureRequestError;
