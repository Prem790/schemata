/**
 * Where to go after signing in (the "next" in /login?next=/…). Only a path on this site is accepted, so a crafted
 * link can't send someone to another site after they sign in; the sign-in pages themselves are skipped (no loop).
 */
export const DEFAULT_AFTER_SIGN_IN = "/chat";

export function safeNext(value: string | null | undefined, fallback = DEFAULT_AFTER_SIGN_IN): string {
  // Browsers drop tabs and line breaks inside an address ("/<tab>/other.site" opens other.site) and read \ as /.
  if (!value || !value.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(value)) return fallback;
  // The same parser the browser uses has the last word on where it leads.
  try {
    if (new URL(value, "https://this.site").origin !== "https://this.site") return fallback;
  } catch {
    return fallback;
  }
  const path = value.split(/[?#]/)[0];
  if (path === "/login" || path === "/signup") return fallback;
  return value;
}
