import * as Sentry from "@sentry/nextjs";

// Server errors go to Sentry when SENTRY_DSN is set. Errors only: no performance tracing, and no personal data
// beyond what an error itself contains (no IP addresses, cookies or request bodies).
const dsn = process.env.SENTRY_DSN;
if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    tracesSampleRate: 0,
    // No IP addresses, cookies, headers or request bodies (which would hold prompts), and no local variables.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      stackFrameVariables: false,
      databaseQueryData: false,
      genAI: { inputs: false, outputs: false },
    },
  });
}
