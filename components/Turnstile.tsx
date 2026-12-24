"use client";

import { useCallback, useEffect, useRef } from "react";

/*
 * Cloudflare Turnstile in the browser, for guest generations. The script loads only when a guest is in the app.
 * For each generation a fresh widget is rendered, its one-time token is collected, and the widget is removed again
 * (the simplest flow Cloudflare documents; no reset/execute timing to get wrong). The widget stays invisible unless
 * Cloudflare wants an interaction, and then a single checkbox appears where it is placed.
 * https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
 */

type TurnstileApi = {
  render(el: HTMLElement, options: Record<string, unknown>): string | undefined;
  remove(id: string): void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
/** How long to wait for the site key and the script before giving up. */
const READY_WAIT_MS = 15_000;
/** How long one check may take, including a checkbox the visitor has to tick. */
const SOLVE_WAIT_MS = 60_000;
/** Turnstile retries a failed challenge by itself; stop after this many errors in a row. */
const MAX_ERRORS = 3;

let loading: Promise<TurnstileApi> | null = null;
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile did not start")));
    s.onerror = () => {
      loading = null;
      reject(new Error("Turnstile could not be loaded"));
    };
    document.head.appendChild(s);
  });
  return loading;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * `siteKey`: undefined while it is still being fetched, null when this server has none (development).
 * Returns a ref for the widget's place on the page and `getToken`, which resolves to a fresh one-time token, or to
 * undefined if the check couldn't run (the server then explains what went wrong).
 */
export function useTurnstile(siteKey: string | null | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const keyRef = useRef(siteKey);
  keyRef.current = siteKey;

  // Start loading the script as soon as we know a key exists, so the first check is quick.
  useEffect(() => {
    if (siteKey) loadTurnstile().catch(() => {});
  }, [siteKey]);

  const getToken = useCallback(async (): Promise<string | undefined> => {
    // Wait for the site key (it comes with the guest's usage) and for the page to have the widget's place.
    const started = Date.now();
    while (keyRef.current === undefined || !ref.current) {
      if (keyRef.current === null || Date.now() - started > READY_WAIT_MS) return undefined;
      await sleep(100);
    }
    const siteKey = keyRef.current;
    if (!siteKey) return undefined;

    let api: TurnstileApi;
    try {
      api = await Promise.race([loadTurnstile(), sleep(12000).then(() => { throw new Error("Verification timed out"); })]);
    } catch {
      return undefined;
    }
    const host = ref.current;
    if (!host) return undefined;

    return new Promise<string | undefined>((resolve) => {
      let id: string | undefined;
      let errors = 0;
      let settled = false;
      const done = (token: string | undefined) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        // Remove the widget after this tick (removing it inside its own callback can confuse it).
        setTimeout(() => {
          if (id) {
            try {
              api.remove(id);
            } catch {
              /* already gone */
            }
          }
        }, 0);
        resolve(token);
      };
      const timer = setTimeout(() => done(undefined), SOLVE_WAIT_MS);
      try {
        id = api.render(host, {
          sitekey: siteKey,
          appearance: "interaction-only",
          theme: "auto",
          callback: (token: string) => done(token),
          // Returning true tells Turnstile the error is handled; it keeps retrying on its own.
          "error-callback": () => {
            errors += 1;
            if (errors >= MAX_ERRORS) done(undefined);
            return true;
          },
          "timeout-callback": () => done(undefined),
          "expired-callback": () => done(undefined),
        });
      } catch {
        done(undefined);
      }
    });
  }, []);

  return { ref, getToken };
}
