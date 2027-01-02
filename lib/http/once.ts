import { createHash } from "node:crypto";

const WINDOW_MS = 5000;
const busy = new Map<string, number>();

/**
 * Lets the same request from the same person start only once in 5 seconds, so a double click or a request the browser
 * sent twice isn't made and paid for twice. Returns null when it is a repeat; otherwise call the function it returns
 * when the work ends (after a quick failure, trying again at once is fine). In memory: there is one app server.
 */
export function startOnce(who: string, request: unknown, now = Date.now()): (() => void) | null {
  const key = createHash("sha256").update(JSON.stringify([who, request])).digest("base64");
  if ((busy.get(key) ?? 0) > now) return null;
  if (busy.size > 1000) for (const [k, until] of busy) if (until <= now) busy.delete(k);
  const until = now + WINDOW_MS;
  busy.set(key, until);
  return () => {
    if (busy.get(key) === until) busy.delete(key);
  };
}
