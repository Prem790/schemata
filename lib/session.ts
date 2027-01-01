import { createHmac, timingSafeEqual } from "node:crypto";
import { getAuth } from "@/lib/auth/server";
import { config } from "@/lib/config";
import { dbEnabled } from "@/lib/db/pool";

export type SessionUser = { id: string; email: string; name: string | null; image: string | null };

/**
 * The signed-in user for this request (from the Better Auth session cookie), or null. Without a database there are
 * no accounts, so this is always null. An account whose email was never confirmed counts as signed out: its email decides
 * who is an admin. A failed lookup (database down) is logged and treated as signed out.
 */
export async function currentUser(req: Request): Promise<SessionUser | null> {
  if (!dbEnabled()) return null;
  try {
    const session = await (await getAuth()).api.getSession({ headers: req.headers });
    if (!session?.user.emailVerified) return null;
    const { id, email, name, image } = session.user;
    return { id, email, name: name || null, image: image ?? null };
  } catch (err) {
    console.error("[session] lookup failed:", (err as Error).message);
    return null;
  }
}

export async function currentUserId(req: Request): Promise<string | null> {
  return (await currentUser(req))?.id ?? null;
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
 * The caller's IP for per-network limits: X-Real-IP, which our proxy (Caddy) sets from the connection itself (the
 * same source Better Auth's sign-in limits use). Without it, the last X-Forwarded-For entry (the address the nearest
 * proxy saw; earlier entries come from the client and can be faked).
 */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = req.headers.get("x-forwarded-for");
  return forwarded?.split(",").map((s) => s.trim()).filter(Boolean).at(-1) || "unknown";
}
