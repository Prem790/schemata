"use client";

import { useEffect } from "react";
import { StatusPage } from "@/components/StatusPage";
import { Button } from "@/components/ui/button";

/** Shown when a page fails to load. Reports the error to Sentry (if set up). */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) import("@sentry/nextjs").then((Sentry) => Sentry.captureException(error)).catch(() => {});
  }, [error]);
  return (
    <StatusPage title="This page didn't load" text="Something went wrong on our side. Try again. If it keeps happening, use Feedback at the foot of the page to tell us.">
      <Button className="h-11 px-5" onClick={reset}>
        Try again
      </Button>
      <Button asChild variant="secondary" className="h-11 px-5">
        {/* A full load, so nothing broken is carried over. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/">Go to the homepage</a>
      </Button>
    </StatusPage>
  );
}
