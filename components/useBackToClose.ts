"use client";

import { useEffect, useRef } from "react";

/**
 * Lets the Back button close something that covers the page (the chat's drawer, a full-screen map or diagram) instead
 * of leaving the page. While it is open the history has one extra entry for the same address, marked `cover`; closing it
 * any other way takes that entry out again.
 */
export function useBackToClose(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return dropCover();
    window.history.pushState({ cover: true }, "");
    const onBack = () => !covered() && closeRef.current();
    window.addEventListener("popstate", onBack);
    return () => {
      window.removeEventListener("popstate", onBack);
      dropCover();
    };
  }, [open]);
}

const covered = () => !!(window.history.state as { cover?: boolean } | null)?.cover;

let dropping = false;
/** Takes out the `cover` entry: on closing, and when Back from another page lands on one with nothing open. */
function dropCover() {
  if (dropping || !covered()) return;
  dropping = true;
  window.addEventListener("popstate", () => (dropping = false), { once: true });
  window.history.back();
}

/** Puts a new entry in the history, or takes over the `cover` entry when the choice was made in something that is closing. */
export function pushEntry(state: object, url: string) {
  if (covered()) window.history.replaceState(state, "", url);
  else window.history.pushState(state, "", url);
}

/** Changes what the current entry says, keeping it a `cover` entry if it is one. */
export function replaceEntry(state: object, url: string) {
  window.history.replaceState(covered() ? { ...state, cover: true } : state, "", url);
}
