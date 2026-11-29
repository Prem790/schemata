import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "@/lib/config";

/**
 * A lightweight identity for the MVP: the user gives a name and email (no password), and we keep
 * their user id in an httpOnly cookie signed with SESSION_SECRET, so the id can't be forged or edited.
 */
export const SESSION_COOKIE = "uml_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 365; // one year

function mac(value: string): string {
  return createHmac("sha256", config.sessionSecret).update(value).digest("base64url");
}

export function signSession(userId: string): string {
  return `${userId}.${mac(userId)}`;
}

/** Returns the user id if the cookie value is authentic, otherwise null. */
export function verifySession(cookie: string | undefined | null): string | null {
  if (!cookie) return null;
  const dot = cookie.lastIndexOf(".");
  if (dot <= 0) return null;
  const userId = cookie.slice(0, dot);
  const given = Buffer.from(cookie.slice(dot + 1));
  const expected = Buffer.from(mac(userId));
  return given.length === expected.length && timingSafeEqual(given, expected) ? userId : null;
}

/** Reads the session cookie from a request's Cookie header. */
export function userIdFromRequest(req: Request): string | null {
  const header = req.headers.get("cookie") ?? "";
  const raw = header
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(`${SESSION_COOKIE}=`));
  return verifySession(raw ? decodeURIComponent(raw.slice(SESSION_COOKIE.length + 1)) : null);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  };
}

/** True when the request carries the owner's API token (Authorization: Bearer <API_TOKEN>). Constant-time compare. */
export function hasApiToken(req: Request): boolean {
  const token = config.apiToken;
  const header = req.headers.get("authorization") ?? "";
  if (!token || !header.startsWith("Bearer ")) return false;
  const hash = (v: string) => createHmac("sha256", "api-token").update(v).digest();
  return timingSafeEqual(hash(header.slice(7).trim()), hash(token));
}

/**
 * The caller's IP for per-network limits. Behind our proxy (Caddy) the last X-Forwarded-For entry is the address
 * the proxy saw; earlier entries come from the client and can be faked.
 */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  const last = forwarded?.split(",").map((s) => s.trim()).filter(Boolean).at(-1);
  return last || req.headers.get("x-real-ip") || "unknown";
}
