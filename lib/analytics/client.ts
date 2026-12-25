"use client";

import { safeProperties, scrubSdkProperties, scrubUrl } from "./privacy";
export { scrubUrl };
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
  if (posthog) { try { fn(posthog); } catch { /* Analytics must not interrupt the user. */ } }
  else queue.push(fn);
}

// An anonymous document id joins browser interactions to API events. Never used for authorization.
let visitor:string|undefined;
export function visitorId(){
  if(!key||typeof window==="undefined"||!window.crypto?.randomUUID)return undefined;
  return visitor??="guest:"+window.crypto.randomUUID();
}
export function visitorHeaders():Record<string,string>{
  const id=visitorId();
  return id?{"x-schemata-visitor":id}:{};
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
          bootstrap: { distinctID: visitorId(), isIdentifiedID: false },
          capture_pageview: false,
          capture_pageleave: true,
          autocapture: false,
          save_campaign_params: false,
          disable_session_recording: true,
          disable_surveys: true,
          advanced_disable_feature_flags: true,
          before_send: (event) => {
            if (!event) return event;
            scrubSdkProperties(event as unknown as Record<string, unknown>);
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
  const clean = safeProperties(event, properties);
  run((ph) => ph.capture(event, clean));
}

/** Links this browser's events to a signed-in account (by its id). */
export function identify(userId: string) {
  if (!userId || /[@?]/.test(userId)) return;
  run((ph) => {
    if (ph.get_distinct_id() !== userId) ph.identify(userId);
  });
}

/** After signing out: later events are anonymous again. */
export function resetAnalytics() {
  visitor = undefined;
  run((ph) => { ph.reset(); });
}
