import { randomUUID } from "node:crypto";
import { beforeEach, describe, it, expect, vi } from "vitest";
import { captureMessage } from "@sentry/node";
import { db } from "@/lib/db/pool";
import { upsertUser } from "@/lib/db/store";
import { recordRun, spendLast24h } from "@/lib/db/usageLog";
import {
  startGeneration,
  startGuestGeneration,
  startRepoAnalysis,
  startUncountedRepoRun,
} from "@/lib/db/rateLimit";
import { POST as ask } from "@/app/api/repos/ask/route";
import { POST as analyse } from "@/app/api/repos/analyse/route";
import { GET as status } from "@/app/api/repos/status/route";
import { repo, askRequest, isolatedDatabase } from "./helpers/askDb";
vi.mock("@sentry/node", () => ({ captureMessage: vi.fn() }));
let userId: string;
vi.mock("@/lib/session", async (actual) => ({
  ...(await actual<typeof import("@/lib/session")>()),
  currentUser: async () => ({ id: userId, email: "user@example.com" }),
}));
describe.skipIf(!process.env.TEST_DATABASE_URL)("rolling spend cap", () => {
  isolatedDatabase();
  const ip = "192.0.2.10";
  const owner = () => startGeneration(null, ip, true);
  const analysis = () => startRepoAnalysis({ userId, guestId: null }, ip);
  const question = () => ask(askRequest({ question: "Where is the entry?" }));
  const denied = { ok: false, code: "spend_daily" };
  const cap = (v: string) => vi.stubEnv("SPEND_CAP_USD_PER_DAY", v);
  beforeEach(async () => {
    await (await db()).query("TRUNCATE generation_events,spend_alerts CASCADE");
    userId = (await upsertUser("user@example.com")).id;
    cap("10");
    vi.stubEnv("AI_OFF", "");
    for (const type of ["DESIGN", "ASK", "REPO"])
      vi.stubEnv("SPEND_CAP_" + type + "_USD_PER_DAY", "0");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("export default 1")),
    );
    vi.clearAllMocks();
  });
  it("allows all kinds below the cap, then denies even owners, guests and admins without blocking cached reads", async () => {
    expect((await question()).status).toBe(200);
    expect((await owner()).ok).toBe(true);
    expect((await analysis()).ok).toBe(true);
    await (
      await db()
    ).query(
      "INSERT INTO generation_events(ip,kind,finished_at,status,cost_usd) VALUES ('test','repo',now(),'failed',10)",
    );
    expect(await owner()).toMatchObject(denied);
    expect(await startGeneration(userId, ip, false)).toMatchObject(denied);
    expect(await startGuestGeneration(randomUUID(), ip)).toMatchObject(denied);
    expect(await analysis()).toMatchObject(denied);
    expect(await startUncountedRepoRun(userId, ip)).toMatchObject(denied);
    const response = await question();
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ code: "spend_daily" });
    expect(await (await ask(askRequest())).json()).toHaveLength(1);
    expect(
      await (
        await status(
          new Request(
            "http://localhost/api/repos/status?" + new URLSearchParams(repo),
          ),
        )
      ).json(),
    ).toMatchObject({ state: "ready" });
    expect(await (await analyse(askRequest())).json()).toMatchObject({
      status: "ready",
    });
    expect(
      (await (await db()).query("SELECT * FROM generation_events")).rowCount,
    ).toBe(4);
  });
  it("keeps individual caps independent when the total cap is off", async () => {
    cap("0");
    await (
      await db()
    ).query(
      "INSERT INTO generation_events(ip,kind,finished_at,cost_usd) SELECT 'test',k,now(),1 FROM unnest(ARRAY['design','repo','repo_chat']) k",
    );
    vi.stubEnv("SPEND_CAP_DESIGN_USD_PER_DAY", "0.5");
    expect(await owner()).toMatchObject(denied);
    expect((await analysis()).ok).toBe(true);
    vi.stubEnv("SPEND_CAP_REPO_USD_PER_DAY", "1");
    expect(await analysis()).toMatchObject(denied);
    vi.stubEnv("SPEND_CAP_ASK_USD_PER_DAY", "1");
    expect((await question()).status).toBe(429);
  });
  it("uses 7-day medians by kind, ignores stale work and sums by finish time", async () => {
    await (
      await db()
    )
      .query(`INSERT INTO generation_events(ip,kind,started_at,finished_at,cost_usd) VALUES
('x','design',now()-interval '2 days',now(),0.2),
('x','design',now()-interval '3 days',now()-interval '2 days',0.4),
('x','design',now()-interval '9 days',now()-interval '8 days',8),
('x','design',now(),null,null),('x','repo',now(),null,null),
('x','repo',now()-interval '31 minutes',null,null)`);
    expect(await spendLast24h("design")).toBeCloseTo(0.5);
    expect(await spendLast24h()).toBeCloseTo(0.55);
    cap("0.56");
    expect(await analysis()).toMatchObject(denied);
  });
  it("counts a map while its job waits or is between two tries, however long that takes", async () => {
    const q = await db();
    const { rows } = await q.query(`INSERT INTO generation_events(ip,kind,started_at,finished_at,cost_usd) VALUES
('x','repo',now()-interval '3 hours',null,null),('x','repo',now()-interval '3 hours',now(),0.01) RETURNING id`);
    for (const { id } of rows) await q.query("INSERT INTO jobs(kind,payload,event_id) VALUES ('test','{}',$1)", [id]);
    expect(await spendLast24h("repo")).toBeCloseTo(0.01 + 2 * 0.01); // one finished run: its cost is the estimate
    await q.query("UPDATE jobs SET status='failed'");
    expect(await spendLast24h("repo")).toBeCloseTo(0.01);
    await q.query("DELETE FROM jobs");
  });
  it("never lets extra people through a shared daily limit, even all at once", async () => {
    vi.stubEnv("RATE_GLOBAL_PER_DAY", "5");
    vi.stubEnv("RATE_REPO_GLOBAL_PER_DAY", "5");
    vi.stubEnv("RATE_IP_PER_DAY", "0");
    const users = await Promise.all(Array.from({ length: 20 }, (_, i) => upsertUser(`many${i}@example.com`)));
    const designs = await Promise.all(users.map((u) => startGeneration(u.id, ip, false)));
    expect(designs.filter((r) => r.ok)).toHaveLength(5);
    const maps = await Promise.all(users.map((u) => startRepoAnalysis({ userId: u.id, guestId: null }, ip)));
    expect(maps.filter((r) => r.ok)).toHaveLength(5);
  });
  it("lets one network use only its share of the day's maps and questions, whatever the number of accounts", async () => {
    vi.stubEnv("RATE_REPO_IP_PER_DAY", "3");
    vi.stubEnv("RATE_ASK_IP_PER_DAY", "3");
    const people = await Promise.all(Array.from({ length: 6 }, (_, i) => upsertUser(`same${i}@example.com`)));
    const maps = [];
    for (const u of people) maps.push(await startRepoAnalysis({ userId: u.id, guestId: null }, ip));
    expect(maps.map((r) => (r.ok ? "ok" : r.code))).toEqual(["ok", "ok", "ok", "repo_ip_daily", "repo_ip_daily", "repo_ip_daily"]);
    expect((await startRepoAnalysis({ userId, guestId: null }, "192.0.2.99")).ok).toBe(true);
    const answers = [];
    for (const u of people.slice(0, 4)) {
      userId = u.id;
      answers.push(await question());
    }
    expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 429]);
    expect((await answers[3].json()).code).toBe("ask_ip_daily");
  });
  it("stops everything new, for everyone, when AI is switched off", async () => {
    vi.stubEnv("AI_OFF", "1");
    const off = { ok: false, code: "ai_off" };
    expect(await owner()).toMatchObject(off);
    expect(await startGuestGeneration(randomUUID(), ip)).toMatchObject(off);
    expect(await analysis()).toMatchObject(off);
    expect(await startUncountedRepoRun(userId, ip)).toMatchObject(off);
    const response = await question();
    expect([response.status, (await response.json()).code]).toEqual([429, "ai_off"]);
    expect(await (await analyse(askRequest())).json()).toMatchObject({ status: "ready" });
    cap("0");
    expect(await owner()).toMatchObject(off);
  });
  it("serializes simultaneous requests across different users and kinds", async () => {
    cap("0.30");
    const t = performance.now();
    const results = await Promise.all(
      Array.from({ length: 24 }, (_, i) =>
        i % 2
          ? startGeneration(null, ip + i, true)
          : startUncountedRepoRun(null, ip + i),
      ),
    );
    const accepted = results.filter((r) => r.ok).length;
    console.log(
      "24 concurrent reservations",
      Math.round(performance.now() - t),
      "ms",
      accepted,
      "accepted",
    );
    expect(await spendLast24h()).toBeCloseTo(0.3);
    expect(
      results.filter((r) => !r.ok && r.code === "spend_daily"),
    ).toHaveLength(24 - accepted);
    expect(captureMessage).toHaveBeenCalledTimes(1);
  });
  it("alerts once per UTC day on actual spend, including failed runs", async () => {
    cap("1");
    const event = await owner();
    if (!event.ok) throw Error(event.message);
    expect(captureMessage).not.toHaveBeenCalled();
    await recordRun(event.eventId, {
      status: "failed",
      totalMs: 10,
      calls: [
        {
          purpose: "repo_chat",
          model: "mock-model",
          tokensIn: 1,
          tokensOut: 1,
          costUsd: 0.81,
          diagramType: null,
          ok: true,
          ms: 1,
        },
      ],
    });
    expect(captureMessage).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ level: "warning" }),
    );
    await question();
    expect(captureMessage).toHaveBeenCalledTimes(1);
  });
});
