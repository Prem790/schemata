import { network } from "./network";

/** Who a limit counts: one address, or for IPv6 the home's whole network, whose addresses anyone can switch between. */
export const clientNetwork = (req: Request): string => network(clientIp(req));

/**
 * The caller's IP: X-Real-IP, which our proxy (Caddy) sets from the connection itself (the
 * same source Better Auth's sign-in limits use). Without it, the last X-Forwarded-For entry (the address the nearest
 * proxy saw; earlier entries come from the client and can be faked).
 */
export function clientIp(req: Request): string {
  const real = req.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = req.headers.get("x-forwarded-for");
  return forwarded?.split(",").map((s) => s.trim()).filter(Boolean).at(-1) || "unknown";
}
