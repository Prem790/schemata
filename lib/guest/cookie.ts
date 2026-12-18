import { randomUUID } from "node:crypto";
import { sign, verifySignature } from "./sign";

/**
 * The guest cookie: an anonymous, signed id per browser, used only to count a visitor's free designs.
 * It holds no personal data. It lasts 30 days so closing the tab doesn't reset the daily limit.
 */
export const GUEST_COOKIE = "schemata.guest";
const MAX_AGE_SEC = 30 * 24 * 60 * 60;
const PURPOSE = "guest-id";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function cookieValue(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/** The guest id from a valid cookie, or null (no cookie, or a forged or damaged one). */
export function readGuestId(req: Request): string | null {
  const raw = cookieValue(req, GUEST_COOKIE);
  if (!raw) return null;
  const [id, signature] = raw.split(".");
  return id && signature && UUID.test(id) && verifySignature(PURPOSE, id, signature) ? id : null;
}

/** This visitor's guest id, or a new one (then `isNew` is true and the response must set the cookie). */
export function guestIdentity(req: Request): { id: string; isNew: boolean } {
  const id = readGuestId(req);
  return id ? { id, isNew: false } : { id: randomUUID(), isNew: true };
}

/** The Set-Cookie header value for a guest id. */
export function guestCookieHeader(id: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${GUEST_COOKIE}=${id}.${sign(PURPOSE, id)}; Path=/; Max-Age=${MAX_AGE_SEC}; HttpOnly; SameSite=Lax${secure}`;
}
