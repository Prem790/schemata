import { config } from "@/lib/config";
import { clientIp } from "@/lib/session";

/**
 * Cloudflare Turnstile: proves a guest generation comes from a real browser, not a script.
 * The browser gets a one-time token from the Turnstile widget; we confirm it with Cloudflare before calling the model.
 * https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 */
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 5000;

export type BotCheck =
  | { ok: true }
  | { ok: false; code: "bot_check_failed" | "bot_check_unavailable" | "bot_check_not_configured"; message: string };

const FAILED: BotCheck = {
  ok: false,
  code: "bot_check_failed",
  message: "We couldn't confirm you're not a bot. Reload the page and try again, or sign in.",
};

export async function verifyTurnstile(token: string | undefined, req: Request): Promise<BotCheck> {
  const secret = config.turnstileSecret;
  if (!secret) {
    // Local development may run without keys; a public server never does.
    if (process.env.NODE_ENV !== "production") return { ok: true };
    return { ok: false, code: "bot_check_not_configured", message: "Guest mode isn't available on this server. Sign in to continue." };
  }
  if (!token) {
    console.warn("[turnstile] no token sent (the bot check didn't finish in the browser)");
    return FAILED;
  }
  try {
    const body = new URLSearchParams({ secret, response: token });
    const ip = clientIp(req);
    if (ip !== "unknown") body.set("remoteip", ip);
    const res = await fetch(VERIFY_URL, { method: "POST", body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
    if (data.success === true) return { ok: true };
    console.warn("[turnstile] token rejected:", (data["error-codes"] ?? []).join(", ") || "no reason given");
    return FAILED;
  } catch (err) {
    console.error("[turnstile] verification failed:", (err as Error).message);
    return { ok: false, code: "bot_check_unavailable", message: "The bot check is unavailable right now. Try again in a minute, or sign in." };
  }
}
