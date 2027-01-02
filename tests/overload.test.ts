// One visitor must not be able to slow the site down or use it up for everyone.
import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { clientNetwork } from "@/lib/http/clientIp";
import { VISITS_PER_MINUTE } from "@/lib/http/visits";
import { createRateLimit } from "@/lib/mcp/rateLimit";
import { keptPicture } from "@/lib/og/keep";
import { middleware } from "@/middleware";

vi.mock("@/lib/db/pool", () => ({ dbEnabled: () => false, db: async () => null }));

describe("link-preview pictures", () => {
  const picture = (text = "png") => vi.fn(async () => new Response(text));
  it("draws each one once, however many ask, and then keeps it", async () => {
    const draw = picture();
    const all = await Promise.all(Array.from({ length: 30 }, () => keptPicture("one", draw)));
    expect(await all[29].text()).toBe("png");
    await keptPicture("one", draw);
    expect(draw).toHaveBeenCalledOnce();
  });
  it("draws one at a time, and sends the rest away when too many wait", async () => {
    let now = 0;
    let most = 0;
    const draw = async () => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 5));
      now--;
      return new Response("x");
    };
    const all = await Promise.all(Array.from({ length: 40 }, (_, i) => keptPicture(`many${i}`, draw)));
    expect(most).toBe(1);
    expect(all.filter((r) => r.status === 200)).toHaveLength(20);
    expect(all.filter((r) => r.status === 503)).toHaveLength(20);
  });
  it("tries again after a failed drawing", async () => {
    await expect(keptPicture("bad", async () => Promise.reject(new Error("no")))).rejects.toThrow("no");
    expect((await keptPicture("bad", picture())).status).toBe(200);
  });
});

it("counts a whole IPv6 home as one visitor", () => {
  const at = (ip: string) => clientNetwork(new Request("http://x/", { headers: { "x-real-ip": ip } }));
  expect(at("2001:db8:1:2::1")).toBe(at("2001:db8:1:2:ffff:0:0:9"));
  expect(at("2001:db8:1:2::1")).not.toBe(at("2001:db8:1:3::1"));
  expect(at("203.0.113.7")).toBe("203.0.113.7");
});

it("stops one visitor after too many requests, and nobody else", async () => {
  vi.stubEnv("NODE_ENV", "production");
  const visit = (ip: string) => middleware(new NextRequest("http://site.test/repos", { headers: { "x-real-ip": ip } }));
  for (let i = 0; i < VISITS_PER_MINUTE; i++) expect((await visit("198.51.100.1")).status).toBe(200);
  const refused = await visit("198.51.100.1");
  expect([refused.status, refused.headers.get("retry-after") !== null]).toEqual([429, true]);
  expect((await visit("198.51.100.2")).status).toBe(200);
  vi.unstubAllEnvs();
});

it("never shuts out a new visitor because others filled the list", () => {
  const take = createRateLimit({ limit: 1, maxAddresses: 2, whenFull: "forget" });
  expect(["a", "b", "c", "c"].map((x) => take(x, 0).ok)).toEqual([true, true, true, false]);
});
