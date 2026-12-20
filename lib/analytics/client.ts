"use client";

import type { PostHog } from "posthog-js";

// Product analytics in the browser (PostHog), only when a project key was set at build time. Cookieless: nothing is
// stored in the browser, so a visitor who isn't signed in counts as new on each visit; signed-in people are matched
// by their account id (never their email). PostHog's code loads on the first interaction (or after 8 seconds), so
// it never slows the first view; events from before then are queued.

const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";

let posthog: PostHog | null = null;
let started = false;
const queue: ((ph: PostHog) => void)[] = [];

function run(fn: (ph: PostHog) => void) {
  if (!key) return;
  if (posthog) fn(posthog);
  else queue.push(fn);
}

/** Share links carry their access token in the address: keep it out of analytics. */
export function scrubUrl(url: string): string {
  return url.replace(/\/s\/[^/?#]+/, "/s/[token]");
}

export function startAnalytics() {
  if (!key || started || typeof window === "undefined") return;
  started = true;
  const load = () =>
    import("posthog-js")
      .then(({ default: ph }) => {
        ph.init(key, {
          api_host: host,
          persistence: "memory",
          person_profiles: "identified_only",
          capture_pageview: "history_change",
          capture_pageleave: true,
          autocapture: false,
          disable_session_recording: true,
          disable_surveys: true,
          advanced_disable_feature_flags: true,
          before_send: (event) => {
            if (!event) return event;
            for (const k of ["$current_url", "$pathname", "$referrer"]) {
              const v = event.properties?.[k];
              if (typeof v === "string") event.properties[k] = scrubUrl(v);
            }
            return event;
          },
        });
        posthog = ph;
        for (const fn of queue.splice(0)) fn(ph);
      })
      .catch(() => {});
  // Load on the visitor's first interaction, or 8 seconds after the page has loaded, whichever comes first, so
  // PostHog's code never competes with the page for the first seconds (Lighthouse and slow phones).
  let loaded = false;
  const once = () => {
    if (loaded) return;
    loaded = true;
    for (const ev of INTERACTIONS) window.removeEventListener(ev, once);
    load();
  };
  const INTERACTIONS = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
  for (const ev of INTERACTIONS) window.addEventListener(ev, once, { passive: true });
  const later = () => setTimeout(once, 8000);
  if (document.readyState === "complete") later();
  else window.addEventListener("load", later, { once: true });
}

/** Records a product event, e.g. track("export_downloaded", { format: ".png" }). */
export function track(event: string, properties?: Record<string, unknown>) {
  run((ph) => ph.capture(event, properties));
}

/** Links this browser's events to a signed-in account (by its id). */
export function identify(userId: string) {
  run((ph) => {
    if (ph.get_distinct_id() !== userId) ph.identify(userId);
  });
}

/** After signing out: later events are anonymous again. */
export function resetAnalytics() {
  run((ph) => ph.reset());
}
