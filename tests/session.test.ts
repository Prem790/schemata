import { describe, expect, it } from "vitest";

describe("signed-in user", () => {
  it("is nobody when there is no database (no accounts), even with an old session cookie", async () => {
    const { currentUser } = await import("@/lib/session");
    delete process.env.DATABASE_URL;
    const req = new Request("http://x", { headers: { cookie: "uml_session=3f1c2a7e-1111-4222-8333-444455556666.sig" } });
    expect(await currentUser(req)).toBeNull();
    // The first import loads the sign-in library, which can take several seconds on a cold start (seen on Windows).
  }, 30_000);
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
    // The proxy's X-Real-IP wins over a forwarded chain.
    expect(clientIp(req({ "x-real-ip": "198.51.100.1", "x-forwarded-for": "6.6.6.6, 203.0.113.9" }))).toBe("198.51.100.1");
    expect(clientIp(req({}))).toBe("unknown");
  });
});
