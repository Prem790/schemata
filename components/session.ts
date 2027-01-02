"use client";

import { useEffect, useState } from "react";
import type { SessionUser } from "@/lib/session";

export type ClientSession = { user: SessionUser | null; historyEnabled: boolean };

let request: Promise<ClientSession | null> | null = null;

/** One request however many parts of the page ask; asked again on the next visit to a page. */
function askSession() {
  request ??= fetch("/api/session")
    .then((r) => (r.ok ? (r.json() as Promise<ClientSession>) : null))
    .catch(() => null)
    .finally(() => setTimeout(() => (request = null), 5000));
  return request;
}

/** Who is signed in, for pages that are the same for everyone. null until the answer is in. */
export function useSession(skip = false): ClientSession | null {
  const [session, setSession] = useState<ClientSession | null>(null);
  useEffect(() => {
    if (skip) return;
    let live = true;
    askSession().then((s) => live && setSession(s));
    return () => {
      live = false;
    };
  }, [skip]);
  return session;
}
