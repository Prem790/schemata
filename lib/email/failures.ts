import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Better Auth sends sign-in emails (codes) itself and only logs a failure, so the page would still say "we sent a
 * code". This notes a failed send for the request being handled, so the sign-in route can answer with an error
 * instead (see app/api/auth/[...all]/route.ts).
 */
// Kept on globalThis: Next can load this module more than once (the sign-in route and the email code may end up in
// different bundles), and every copy must share one store.
const g = globalThis as unknown as { __emailFailures?: AsyncLocalStorage<{ failed: boolean }> };
const current = (g.__emailFailures ??= new AsyncLocalStorage<{ failed: boolean }>());

/** Runs one request and reports whether any email in it failed to send. */
export async function trackEmailFailures<T>(fn: () => Promise<T>): Promise<{ result: T; emailFailed: boolean }> {
  const box = { failed: false };
  const result = await current.run(box, fn);
  return { result, emailFailed: box.failed };
}

/** Runs something that outlives the request, so a failure in it isn't reported as the request's. */
export const outsideRequest = <T>(fn: () => T): T => current.exit(fn);

/** Called when sending an email failed (outside a tracked request this does nothing). */
export function noteEmailFailure(): void {
  const box = current.getStore();
  if (box) box.failed = true;
}
