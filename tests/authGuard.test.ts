// The guard in front of sign-in: what an attacker with many addresses can't get around, and which endpoints are open.
import { readFileSync, readdirSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OPEN, createAuthGuard, inbox } from "@/lib/auth/guard";
import { network } from "@/lib/http/network";

vi.mock("@/lib/auth/server", () => ({ getAuth: async () => null }));

const post = (path: string, body: unknown, ip = "203.0.113.1", method = "POST") =>
  new Request(`https://site.test/api/auth${path}`, {
    method,
    headers: { "content-type": "application/json", "x-real-ip": ip },
    body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });
/** A guard whose Better Auth answers with `status` and remembers what reached it. */
function setup(status: number | ((body: Record<string, unknown>) => number)) {
  const guard = createAuthGuard({ limits: true });
  const reached: Record<string, unknown>[] = [];
  const call = async (path: string, body: unknown, ip?: string, method?: string) => {
    const res = await guard(post(path, body, ip, method), async (r) => {
      const b = r.method === "POST" ? ((await r.json()) as Record<string, unknown>) : {};
      reached.push(b);
      return new Response("{}", { status: typeof status === "number" ? status : status(b) });
    });
    return { status: res.status, code: ((await res.json().catch(() => ({}))) as { code?: string }).code };
  };
  return { call, reached };
}
const many = (n: number) => Array.from({ length: n }, (_, i) => `198.51.${Math.floor(i / 250)}.${(i % 250) + 1}`);

describe("sign-in guard", () => {
  afterEach(() => vi.useRealTimers());

  it("stops password guessing on one account from many addresses, all at once, and lets go after 15 minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { call } = setup((b) => (b.password === "right" ? 200 : 401));
    const tries = await Promise.all(many(60).map((ip) => call("/sign-in/email", { email: "Vic@Example.com", password: "wrong" }, ip)));
    expect(tries.filter((t) => t.status === 401)).toHaveLength(10);
    expect(tries.filter((t) => t.code === "ACCOUNT_LIMIT")).toHaveLength(50);
    // Nobody else is affected, and an address without an account behaves the same.
    expect((await call("/sign-in/email", { email: "other@example.com", password: "right" })).status).toBe(200);
    vi.setSystemTime(Date.now() + 15 * 60_000 + 1);
    expect((await call("/sign-in/email", { email: "vic@example.com", password: "right" })).status).toBe(200);
  });

  it("doesn't count right passwords or refusals, and a password reset opens the account again", async () => {
    const { call } = setup((b) => (b.password === "wrong" ? 401 : b.password === "unverified" ? 403 : 200));
    const email = "a@example.com";
    for (let i = 0; i < 30; i++) expect((await call("/sign-in/email", { email, password: "unverified" })).status).toBe(403);
    for (let i = 0; i < 10; i++) await call("/sign-in/email", { email, password: "wrong" });
    expect((await call("/sign-in/email", { email, password: "right" })).status).toBe(429);
    await call("/email-otp/reset-password", { email, otp: "123456", password: "new" });
    expect((await call("/sign-in/email", { email, password: "right" })).status).toBe(200);
  });

  it("sends at most 5 emails an hour and 10 a day to one inbox, whatever asks for them", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { call, reached } = setup(200);
    const ask = async () => {
      const ips = many(40);
      for (let i = 0; i < 40; i++) {
        const email = ["v.ic@gmail.com", "VIC+x@gmail.com", "vic@googlemail.com", `vic+${i}@gmail.com`][i % 4];
        if (i % 3 === 0) await call("/sign-up/email", { email, password: "p", name: "n" }, ips[i]);
        else if (i % 3 === 1) await call("/email-otp/request-password-reset", { email }, ips[i]);
        else await call("/email-otp/send-verification-otp", { email, type: "email-verification" }, ips[i]);
      }
      return reached.length;
    };
    expect(await ask()).toBe(5);
    vi.setSystemTime(Date.now() + 3_600_001);
    expect(await ask()).toBe(10);
    vi.setSystemTime(Date.now() + 3_600_001);
    expect(await ask()).toBe(10);
  });

  it("limits how many different people one network can email in a day", async () => {
    const { call, reached } = setup(200);
    for (let i = 0; i < 120; i++) await call("/email-otp/request-password-reset", { email: `p${i}@example.com` }, `2001:db8:1:2::${i.toString(16)}`);
    expect(reached).toHaveLength(100);
  });

  it("doesn't use up emails when sign-up was refused before sending", async () => {
    const { call, reached } = setup(400);
    for (let i = 0; i < 20; i++) await call("/sign-up/email", { email: "b@example.com", password: "weak", name: "B" });
    expect(reached).toHaveLength(20);
  });

  it("opens only the endpoints the app uses", async () => {
    const { call, reached } = setup(200);
    for (const path of ["/change-password", "/verify-password", "/unlink-account", "/list-sessions", "/get-access-token", "/refresh-token", "/update-session", "/revoke-sessions", "/delete-user", "/set-password", "/email-otp/check-verification-otp", "/sign-in/email-otp", "/sign-in/email/", "//sign-in/email"])
      for (const method of ["POST", "GET"]) expect((await call(path, {}, undefined, method)).status, `${method} ${path}`).toBe(404);
    expect(reached).toHaveLength(0);
    expect((await call("/callback/google?code=1&state=2", null, undefined, "GET")).status).toBe(200);
    expect((await call("/sign-out", {})).status).toBe(200);
  });

  it("keeps every endpoint open that a page calls", () => {
    const files = (readdirSync("components", { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
    const calls = new Set(files.flatMap((f) => [...readFileSync(`components/${f}`, "utf8").matchAll(/\bauthClient\s*((?:\.\s*[a-zA-Z]+\s*)+)\(/g)].map((m) => m[1].replace(/\s/g, ""))));
    // authClient.emailOtp.verifyEmail() calls /email-otp/verify-email.
    const path = (call: string) => call.replaceAll(".", "/").replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    const closed = [...calls].map(path).filter((p) => !OPEN.has(`POST ${p}`) && !OPEN.has(`GET ${p}`));
    expect(calls.size).toBeGreaterThanOrEqual(11);
    expect(closed).toEqual([]);
  });

  it("passes on only the fields our forms send", async () => {
    const { call, reached } = setup(200);
    await call("/update-user", { name: " Prem ", image: "https://evil.example/x.png", email: "x@example.com" });
    await call("/sign-up/email", { name: "P", email: "p@example.com", password: "pw", image: "https://evil.example/x.png", callbackURL: "/x" });
    expect(reached).toEqual([{ name: "Prem" }, { name: "P", email: "p@example.com", password: "pw" }]);
    expect((await call("/update-user", { name: "x".repeat(81) })).status).toBe(400);
    expect((await call("/update-user", { image: "https://evil.example/x.png" })).status).toBe(400);
    expect((await call("/email-otp/send-verification-otp", { email: "p@example.com", type: "sign-in" })).status).toBe(400);
    expect((await call("/sign-in/email", "email=a&password=b")).status).toBe(400);
    expect((await call("/sign-in/email", { email: "p@example.com", password: "x".repeat(20_000) })).status).toBe(413);
  });

  it("recognises one inbox and one network", () => {
    expect(inbox("J.Doe+news@Gmail.com")).toBe("jdoe@gmail.com");
    expect(inbox("j.doe+news@example.com")).toBe("j.doe@example.com");
    expect(network("203.0.113.9")).toBe("203.0.113.9");
    expect(network("2001:db8:0:1::5")).toBe(network("2001:0db8:0000:0001:ffff:1:2:3"));
    expect(network("2001:db8::5")).toBe("2001:db8:0:0");
  });
});
