/**
 * Where to go after signing in (the "next" in /login?next=/…). Only a path on this site is accepted, so a crafted
 * link can't send someone to another site after they sign in; the sign-in pages themselves are skipped (no loop).
 */
export const DEFAULT_AFTER_SIGN_IN = "/chat";

export function safeNext(value: string | null | undefined, fallback = DEFAULT_AFTER_SIGN_IN): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return fallback;
  const path = value.split(/[?#]/)[0];
  if (path === "/login" || path === "/signup") return fallback;
  return value;
}
