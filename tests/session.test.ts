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
