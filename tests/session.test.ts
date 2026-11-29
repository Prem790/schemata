import { describe, expect, it } from "vitest";
import { SESSION_COOKIE, signSession, userIdFromRequest, verifySession } from "@/lib/session";

describe("session cookie", () => {
  const id = "3f1c2a7e-1111-4222-8333-444455556666";

  it("round-trips a signed user id", () => {
    expect(verifySession(signSession(id))).toBe(id);
  });

  it("rejects edited or unsigned values", () => {
    const forged = signSession(id).replace(id, "3f1c2a7e-1111-4222-8333-444455556667");
    expect(verifySession(forged)).toBeNull();
    expect(verifySession(id)).toBeNull();
    expect(verifySession("")).toBeNull();
  });

  it("reads the cookie from a request", () => {
    const req = new Request("http://x", { headers: { cookie: `a=1; ${SESSION_COOKIE}=${encodeURIComponent(signSession(id))}` } });
    expect(userIdFromRequest(req)).toBe(id);
  });
});

describe("API token and client IP", () => {
  it("accepts only the exact owner's token", async () => {
    const { hasApiToken } = await import("@/lib/session");
    process.env.API_TOKEN = "owner-secret-token";
    const req = (h: Record<string, string>) => new Request("http://x/api/generate", { method: "POST", headers: h });
    expect(hasApiToken(req({ authorization: "Bearer owner-secret-token" }))).toBe(true);
    expect(hasApiToken(req({ authorization: "Bearer owner-secret-tokenX" }))).toBe(false);
    expect(hasApiToken(req({}))).toBe(false);
    delete process.env.API_TOKEN;
    expect(hasApiToken(req({ authorization: "Bearer " }))).toBe(false); // no token configured: never matches
  });

  it("uses the address the proxy saw, not what the client claims", async () => {
    const { clientIp } = await import("@/lib/session");
    const req = (h: Record<string, string>) => new Request("http://x/", { headers: h });
    expect(clientIp(req({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(clientIp(req({ "x-real-ip": "198.51.100.1" }))).toBe("198.51.100.1");
    expect(clientIp(req({}))).toBe("unknown");
  });
});
