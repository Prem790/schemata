// Guest mode end to end against a real Postgres when TEST_DATABASE_URL is set (skipped otherwise):
// generating without an account, follow-ups from the signed chat token, the bot check, the daily limits,
// saving the chat after sign-in, and signed-in generation staying as it was. The model is the mock provider.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Pool } from "pg";

const url = process.env.TEST_DATABASE_URL;

let signedIn: string | null = null;
vi.mock("@/lib/session", async (actual) => ({ ...(await actual<typeof import("@/lib/session")>()), currentUserId: async () => signedIn }));
vi.mock("@/lib/uml/render", () => ({
  renderPlantUml: async () => ({ ok: true, svg: "<svg xmlns='http://www.w3.org/2000/svg'><text>ok</text></svg>", ms: 1 }),
}));

// Cloudflare's answer to the bot check.
let turnstilePasses = true;
let turnstileCalls = 0;

describe.skipIf(!url)("guest mode (integration)", () => {
  let pool: typeof import("@/lib/db/pool");
  let store: typeof import("@/lib/db/store");
  let generate: typeof import("@/app/api/generate/route");
  let usage: typeof import("@/app/api/guest/usage/route");
  let importRoute: typeof import("@/app/api/guest/import/route");
  let user: string;

  type Body = { prompt: string; diagram_types: string[]; guest_state?: string; turnstile_token?: string; conversation_id?: string };
  const post = (body: Body, opts: { cookie?: string; ip?: string } = {}) =>
    generate.POST(
      new Request("http://localhost:3000/api/generate?stream=false", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": opts.ip ?? "203.0.113.10", ...(opts.cookie ? { cookie: opts.cookie } : {}) },
        body: JSON.stringify({ turnstile_token: "token", ...body }),
      }),
    );
  const guestCookie = (res: Response) => res.headers.get("set-cookie")?.split(";")[0] ?? null;
  const design = { prompt: "A library system where members borrow and return books.", diagram_types: ["component", "class"] };
  const usageFor = async (cookie: string | undefined, ip: string) =>
    (await usage.GET(new Request("http://localhost:3000/api/guest/usage", { headers: { "x-real-ip": ip, ...(cookie ? { cookie } : {}) } }))).json();

  beforeAll(async () => {
    const guestUrl = new URL(url!);
    guestUrl.pathname += "_guest";
    const admin = new Pool({ connectionString: url });
    await admin.query(`CREATE DATABASE "${guestUrl.pathname.slice(1)}"`).catch(() => {});
    await admin.end();
    const reset = new Pool({ connectionString: guestUrl.toString() });
    await reset.query(
      "DROP TABLE IF EXISTS daily_maps, audit_log, site_feedback, repo_feedback, spend_alerts, repo_answers, jobs, repo_analyses, repos, llm_calls, share_links, auth_verifications, auth_accounts, auth_sessions, generation_events, feedback, diagrams, versions, conversations, users, schema_migrations CASCADE",
    );
    await reset.end();
    process.env.DATABASE_URL = guestUrl.toString();
    process.env.LLM_PROVIDER = "mock";
    process.env.TURNSTILE_SECRET_KEY = "1x0000000000000000000000000000000AA";
    process.env.RATE_GUEST_PER_DAY = "3";
    process.env.RATE_GUEST_IP_PER_DAY = "10";
    process.env.LLM_PRICES = "mock-model=1/2";
    vi.stubGlobal("fetch", async (input: string | URL | Request) => {
      if (String(input).includes("challenges.cloudflare.com")) {
        turnstileCalls++;
        return Response.json({ success: turnstilePasses });
      }
      throw new Error(`unexpected fetch ${String(input)}`);
    });
    pool = await import("@/lib/db/pool");
    store = await import("@/lib/db/store");
    generate = await import("@/app/api/generate/route");
    usage = await import("@/app/api/guest/usage/route");
    importRoute = await import("@/app/api/guest/import/route");
    user = (await store.upsertUser("member@example.com", "Member")).id;
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await pool?.closeDb();
  });
  beforeEach(() => {
    signedIn = null;
    turnstilePasses = true;
  });

  it("generates for a guest, sets the guest cookie and returns the chat as a token", async () => {
    const res = await post(design, { ip: "203.0.113.1" });
    expect(res.status).toBe(200);
    const cookie = guestCookie(res);
    expect(cookie).toMatch(/^schemata\.guest=/);
    const out = await res.json();
    expect(out.status).toBe("completed");
    expect(out.conversation_id).toBeNull();
    expect(out.diagrams).toHaveLength(2);
    expect(out.guest_remaining).toBe(2);
    expect(typeof out.guest_state).toBe("string");
    expect(await usageFor(cookie!, "203.0.113.1")).toMatchObject({ guestMode: true, limit: 3, remaining: 2, maxDiagrams: 4 });
    // Nothing about the chat is saved for a guest.
    const { rows } = await (await pool.db()).query("SELECT count(*)::int AS n FROM conversations");
    expect(rows[0].n).toBe(0);
    // Its cost is still tracked: the run, and each model call, against the guest.
    const run = await (await pool.db()).query(
      `SELECT e.status, e.llm_calls, e.cost_usd, e.total_ms, (SELECT count(*)::int FROM llm_calls c WHERE c.event_id = e.id) AS rows
         FROM generation_events e WHERE e.guest_id IS NOT NULL AND e.ip = '203.0.113.1'`,
    );
    expect(run.rows).toHaveLength(1);
    expect(run.rows[0]).toMatchObject({ status: "completed" });
    expect(run.rows[0].llm_calls).toBeGreaterThan(0);
    expect(run.rows[0].rows).toBe(run.rows[0].llm_calls);
    expect(run.rows[0].cost_usd).not.toBeNull();
    expect(run.rows[0].total_ms).toBeGreaterThanOrEqual(0);
  }, 30_000);

  it("streams the chat token to a guest just before the final event", async () => {
    const res = await generate.POST(
      new Request("http://localhost:3000/api/generate", {
        method: "POST",
        headers: { "content-type": "application/json", "x-real-ip": "203.0.113.7" },
        body: JSON.stringify({ ...design, turnstile_token: "token" }),
      }),
    );
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(guestCookie(res)).toMatch(/^schemata\.guest=/);
    const text = await res.text();
    const events = [...text.matchAll(/^event: (\S+)$/gm)].map((m) => m[1]);
    expect(events).not.toContain("conversation");
    expect(events.slice(-2)).toEqual(["guest_state", "done"]);
    const data = JSON.parse(/event: guest_state\ndata: (.*)\n/.exec(text)![1]);
    expect(data.remaining).toBe(2);
    expect(data.token.length).toBeGreaterThan(100);
  }, 30_000);

  it("updates the design on a follow-up, then saves the whole chat to the account after sign-in", async () => {
    const first = await post(design, { ip: "203.0.113.2" });
    const cookie = guestCookie(first)!;
    const token1 = (await first.json()).guest_state;

    const second = await post({ prompt: "Add email reminders for overdue loans.", diagram_types: ["component", "class"], guest_state: token1 }, { cookie, ip: "203.0.113.2" });
    expect(second.status).toBe(200);
    expect(guestCookie(second)).toBeNull(); // existing cookie, nothing to set
    const out2 = await second.json();
    expect(out2.updated_from_version).toBe(1);
    expect(out2.changes.length).toBeGreaterThan(0);

    // Not signed in, a forged token, or someone else's browser: refused.
    const save = (token: string, c?: string) =>
      importRoute.POST(
        new Request("http://localhost:3000/api/guest/import", {
          method: "POST",
          headers: { "content-type": "application/json", ...(c ? { cookie: c } : {}) },
          body: JSON.stringify({ guest_state: token }),
        }),
      );
    expect((await save(out2.guest_state, cookie)).status).toBe(401);
    signedIn = user;
    expect((await save(out2.guest_state.replace("overdue loans", "anything else"), cookie)).status).toBe(400);
    expect((await save(out2.guest_state)).status).toBe(400);

    const saved = await save(out2.guest_state, cookie);
    expect(saved.status).toBe(200);
    const { conversation_id } = await saved.json();
    const chat = await store.getConversation(user, conversation_id);
    expect(chat?.versions.map((v) => v.versionNo)).toEqual([1, 2]);
    expect(chat?.versions[1].prompt).toBe("Add email reminders for overdue loans.");
    expect(chat?.versions.every((v) => v.diagrams.length === 2)).toBe(true);
    // The follow-up builds on version 1 in the account too, so the next message continues the same design.
    const lines = await store.getDesignLines(conversation_id);
    expect(lines).toHaveLength(1);
    expect(lines[0].versionNo).toBe(2);
    expect(lines[0].effectivePrompt).toContain("overdue loans");
  }, 30_000);

  it("refuses a guest when the bot check fails, without using up a free design", async () => {
    const first = await post(design, { ip: "203.0.113.3" });
    const cookie = guestCookie(first)!;
    turnstilePasses = false;
    const res = await post(design, { cookie, ip: "203.0.113.3" });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("bot_check_failed");
    expect((await usageFor(cookie, "203.0.113.3")).remaining).toBe(2);
  }, 30_000);

  it("limits guests to 4 diagram types and rejects an edited or foreign chat token", async () => {
    const many = await post({ ...design, diagram_types: ["component", "class", "sequence", "state", "activity"] }, { ip: "203.0.113.4" });
    expect(many.status).toBe(400);
    expect((await many.json()).error.code).toBe("too_many_diagrams");

    const first = await post(design, { ip: "203.0.113.4" });
    const cookie = guestCookie(first)!;
    const token = (await first.json()).guest_state as string;
    const edited = await post({ ...design, guest_state: token.replace("borrow", "steal") }, { cookie, ip: "203.0.113.4" });
    expect(edited.status).toBe(400);
    expect((await edited.json()).error.code).toBe("invalid_guest_state");
    const otherBrowser = await post({ ...design, guest_state: token }, { ip: "203.0.113.4" });
    expect(otherBrowser.status).toBe(400);
  }, 30_000);

  it("stops a guest after 3 designs a day, follow-ups included, and a network after 10", async () => {
    const ip = "203.0.113.5";
    const first = await post(design, { ip });
    const cookie = guestCookie(first)!;
    expect((await post(design, { cookie, ip })).status).toBe(200);
    expect((await post(design, { cookie, ip })).status).toBe(200);
    const over = await post(design, { cookie, ip });
    expect(over.status).toBe(429);
    expect(over.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect((await over.json()).error.code).toBe("guest_daily");
    expect((await usageFor(cookie, ip)).remaining).toBe(0);

    // Clearing cookies gives a new guest id, but the network allowance still runs out.
    process.env.RATE_GUEST_IP_PER_DAY = "4";
    try {
      expect((await post(design, { ip })).status).toBe(200);
      const network = await post(design, { ip });
      expect(network.status).toBe(429);
      expect((await network.json()).error.code).toBe("guest_ip_daily");
    } finally {
      process.env.RATE_GUEST_IP_PER_DAY = "10";
    }
  }, 60_000);

  it("leaves signed-in generation unchanged: saved chat, no guest cookie, no bot check", async () => {
    signedIn = user;
    const before = turnstileCalls;
    const res = await post({ ...design, turnstile_token: undefined } as Body, { ip: "203.0.113.6" });
    expect(res.status).toBe(200);
    expect(guestCookie(res)).toBeNull();
    const out = await res.json();
    expect(out.conversation_id).toMatch(/^[0-9a-f-]{36}$/);
    expect(out.guest_state).toBeNull();
    expect(turnstileCalls).toBe(before);
    expect(await usageFor(undefined, "203.0.113.6")).toEqual({ guestMode: false });
  }, 30_000);
});
