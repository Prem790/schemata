import { MockProvider } from "@/lib/llm/mock";
import { askBody } from "@/lib/repo/askContext";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { db } from "@/lib/db/pool";
import { upsertUser } from "@/lib/db/store";
import { POST as feedback } from "@/app/api/feedback/route";
import { POST as analyse } from "@/app/api/repos/analyse/route";
import { POST } from "@/app/api/repos/ask/route";
import { repo, askRequest, isolatedDatabase } from "./helpers/askDb";
let user: string | null = null;
vi.mock("@/lib/session", async (actual) => ({
  ...(await actual<typeof import("@/lib/session")>()),
  currentUserId: async () => user,
  currentUser: async () => (user ? { id: user } : null),
}));
describe.skipIf(!process.env.TEST_DATABASE_URL)("Ask protections", () => {
  isolatedDatabase();
  const send = (extra?: object) => POST(askRequest(extra));
  const question = { question: "Where does it start?" };
  const verified = { ...question, turnstile_token: "valid" };
  let readable = true;
  beforeEach(async () => {
    user = null;
    readable = true;
    await (await db()).query("TRUNCATE generation_events CASCADE");
    vi.stubEnv("REPO_CHAT_DAILY_CAP", "100");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "test");
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) =>
      String(url).includes("siteverify")
        ? Response.json({
            success: (init.body as URLSearchParams).get("response") === "valid",
          })
        : readable
          ? new Response("export default 1")
          : new Response(null, { status: 404 }),
    );
  });
  it("rejects missing and invalid tokens before reservation and allows history", async () => {
    for (const extra of [question, { ...question, turnstile_token: "invalid" }])
      expect((await send(extra)).status).toBe(403);
    expect(await (await send()).json()).toEqual([]);
    expect(
      (await (await db()).query("SELECT id FROM generation_events")).rowCount,
    ).toBe(0);
  });
  it("stops a seventh failed attempt and counts failures globally", async () => {
    readable = false;
    for (let i = 0; i < 6; i++) expect((await send(verified)).status).toBe(422);
    const blocked = await send(verified);
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error).toContain("6 question attempts");
    vi.stubEnv("REPO_CHAT_DAILY_CAP", "6");
    user = (await upsertUser("other@example.com")).id;
    const global = await send(question);
    expect(global.status).toBe(429);
    expect((await global.json()).error).toContain("Schemata");
    expect((await (await db()).query("SELECT * FROM llm_calls")).rowCount).toBe(
      6,
    );
  });
  it("isolates history and clearing between accounts without challenges", async () => {
    const a = (await upsertUser("a@example.com")).id;
    user = a;
    expect((await send(question)).status).toBe(200);
    user = (await upsertUser("b@example.com")).id;
    expect(await (await send()).json()).toEqual([]);
    expect((await send({ clear: true })).status).toBe(200);
    user = a;
    expect(await (await send()).json()).toHaveLength(1);
  });
  it("uses only the caller's recent answers, newest first, and forgets cleared IDs", async () => {
    vi.stubEnv("RATE_ASK_USER_PER_DAY", "12");
    vi.stubEnv("RATE_ASK_USER_ATTEMPTS_PER_DAY", "15");
    user = (await upsertUser("foreign@example.com")).id;
    const other = await (await send({ question: "FOREIGN" })).json();
    user = (await upsertUser("reader@example.com")).id;
    const recent = [{ eventId: other.eventId }];
    for (let i = 0; i < 4; i++) {
      const response = await send({ question: "mine-" + i });
      expect(response.status).toBe(200);
      recent.push({ eventId: (await response.json()).eventId });
    }
    await (
      await db()
    ).query(
      "UPDATE repo_answers SET answer=jsonb_set(answer,'{text}',to_jsonb(repeat('z',3000)))",
    );
    const spy = vi.spyOn(MockProvider.prototype, "generateJson");
    try {
      const ask = async () => {
        const response = await send({ ...question, recent });
        expect(response.status).toBe(200);
        expect((await response.json()).answer.paths).toEqual(["src/index.ts"]);
        return JSON.parse(spy.mock.calls.at(-1)![0].user).context;
      };
      const text = await ask();
      expect(spy).toHaveBeenCalledTimes(2);
      expect(text.length).toBeLessThanOrEqual(2000);
      expect(text.match(/mine-\d/g)).toEqual(["mine-3", "mine-2", "mine-1"]);
      expect(text).not.toContain("FOREIGN");
      await send({ clear: true });
      expect(await ask()).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  }, 20_000); // Several PostgreSQL round trips: allow headroom on slower machines.
  it("binds guest previews to the guest cookie and refuses altered text", async () => {
    vi.stubEnv("RATE_ASK_GUEST_PER_DAY", "10");
    const first = await send(verified);
    const cookie = first.headers.get("set-cookie")!.split(";")[0];
    const turn = await first.json();
    const body = JSON.parse(askBody({ ...repo, ...verified }, [turn], false));
    const spy = vi.spyOn(MockProvider.prototype, "generateJson");
    try {
      const ask = async (same: boolean) => {
        const req = askRequest(body);
        if (same) req.headers.set("cookie", cookie);
        expect((await POST(req)).status).toBe(200);
        return JSON.parse(spy.mock.calls.at(-1)![0].user).context;
      };
      expect(await ask(true)).toContain(question.question);
      expect(await ask(false)).toBeUndefined();
      body.recent[0].text = "forged";
      expect(await ask(true)).toBeUndefined();
      expect(
        JSON.parse(askBody({ ...repo, ...verified }, [], false)).recent,
      ).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
  });
  it("honours the configured success and attempt ceilings for accounts", async () => {
    user = (await upsertUser("limits@example.com")).id;
    vi.stubEnv("RATE_ASK_USER_PER_DAY", "1");
    vi.stubEnv("RATE_ASK_USER_ATTEMPTS_PER_DAY", "2");
    readable = false;
    expect((await send(question)).status).toBe(422);
    readable = true;
    expect((await send(question)).status).toBe(200);
    expect((await send(question)).status).toBe(429);
    vi.stubEnv("RATE_ASK_USER_PER_DAY", "3");
    expect((await (await send(question)).json()).error).toContain(
      "2 question attempts",
    );
  });
  it.each([
    ["feedback", feedback],
    ["analyse", analyse],
  ] as const)("enforces the same limit on %s", async (_, post) => {
    user = (await upsertUser("body@example.com")).id;
    const request = new Request(askRequest().url, {
      method: "POST",
      body: "x".repeat(8193),
      headers: { "content-type": "application/json", "content-length": "2" },
    });
    expect((await post(request)).status).toBe(413);
  });
  it("cancels a chunked body over 8192 bytes before EOF", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode("x".repeat(8191)));
        c.enqueue(new TextEncoder().encode("é"));
      },
      cancel,
    });
    const req = new Request(askRequest().url, {
      method: "POST",
      body,
      duplex: "half",
      headers: { "content-type": "application/json" },
    } as RequestInit);
    expect(req.headers.has("content-length")).toBe(false);
    expect((await POST(req)).status).toBe(413);
    expect(cancel).toHaveBeenCalled();
  });
});
