import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as submit } from "@/app/api/feedback/general/route";
import { GET as csv } from "@/app/api/feedback/general/export/route";
import { POST as vote, GET as read } from "@/app/api/feedback/repo/route";
import { POST as ask } from "@/app/api/repos/ask/route";
import { db } from "@/lib/db/pool";
import { upsertUser } from "@/lib/db/store";
import { siteFeedback, mapAccuracy } from "@/lib/feedback/site";
import { isolatedDatabase, askRequest } from "./helpers/askDb";
let user: { id: string; email: string } | null = null;
vi.mock("@/lib/session", async (actual) => ({
  ...(await actual<typeof import("@/lib/session")>()),
  currentUser: async () => user,
}));
const request = (body: object, cookie = "") =>
  new Request("http://localhost/api/feedback", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-real-ip": "192.0.2.20",
      "user-agent": "Fixture",
      cookie,
    },
    body: JSON.stringify(body),
  });
const token = { turnstile_token: "ok" };
const message = {
  message: '=1+2,"line"\nnext',
  rating: 4,
  path: "/chat?secret=123#history",
};
const cookie = (r: Response) => r.headers.get("set-cookie")!.split(";")[0];
describe.skipIf(!process.env.TEST_DATABASE_URL)(
  "site and repository feedback",
  () => {
    isolatedDatabase();
    let analysisId: string;
    const account = async (email = "user@example.com") => {
      const { id } = await upsertUser(email);
      user = { id, email };
    };
    beforeEach(async () => {
      user = null;
      const pool = await db();
      await pool.query(
        "TRUNCATE site_feedback,repo_feedback,generation_events CASCADE",
      );
      analysisId = (await pool.query("SELECT id FROM repo_analyses LIMIT 1"))
        .rows[0].id;
      vi.stubEnv("TURNSTILE_SECRET_KEY", "test");
      vi.stubEnv("ADMIN_EMAILS", "admin@example.com");
      vi.stubGlobal("fetch", async (url: string, init: RequestInit) =>
        String(url).includes("siteverify")
          ? Response.json({
              success: (init.body as URLSearchParams).get("response") === "ok",
            })
          : new Response("export default 1"),
      );
    });
    it("requires guest verification, validates limits and strips query strings", async () => {
      expect((await submit(request(message))).status).toBe(403);
      for (const extra of [
        { message: " " },
        { message: "x".repeat(2001) },
        { rating: 6 },
        { email: "invalid" },
        { path: "https://example.com" },
      ])
        expect(
          (await submit(request({ ...message, ...extra, ...token }))).status,
        ).toBe(400);
      const r = await submit(
        request({ ...message, ...token, email: "guest@example.com" }),
      );
      expect(r.status).toBe(201);
      expect(cookie(r)).toContain("schemata.guest");
      expect(await siteFeedback()).toMatchObject([
        {
          path: "/chat",
          message: message.message,
          email: "guest@example.com",
          rating: 4,
          user_agent: "Fixture",
        },
      ]);
    });
    it("enforces five per rolling hour across guests and users under concurrency", async () => {
      const responses = await Promise.all(
        Array.from({ length: 7 }, () =>
          submit(request({ ...token, message: "ok", path: "/" })),
        ),
      );
      expect(responses.filter((r) => r.status === 201)).toHaveLength(5);
      expect(responses.filter((r) => r.status === 429)).toHaveLength(2);
      await account();
      expect((await submit(request(message))).status).toBe(429);
      await (
        await db()
      ).query(
        "UPDATE site_feedback SET created_at=now()-interval '61 minutes'",
      );
      expect((await submit(request(message))).status).toBe(201);
    });
    it("uses the account email and exports safely quoted CSV only for admins", async () => {
      expect((await csv(request({}))).status).toBe(403);
      await account();
      expect(
        (await submit(request({ ...message, email: "fake@example.com" })))
          .status,
      ).toBe(201);
      expect((await csv(request({}))).status).toBe(403);
      await account("admin@example.com");
      const r = await csv(request({}));
      expect(r.status).toBe(200);
      expect(r.headers.get("cache-control")).toContain("no-store");
      const text = await r.text();
      expect(text).toContain("user@example.com");
      expect(text).not.toContain("fake@example.com");
      expect(text).not.toContain("secret");
      expect(text).toContain(`"'=1+2,""line""`);
    });
    it("shows the latest 50 but exports older entries too", async () => {
      await account("admin@example.com");
      await (
        await db()
      ).query(
        "INSERT INTO site_feedback(user_id,message,path,ip_hash,created_at) SELECT $1,'row-'||i,'/','h',now()-i*interval '1 minute' FROM generate_series(1,51) i",
        [user!.id],
      );
      const rows = await siteFeedback();
      expect(rows).toHaveLength(50);
      expect(rows[0].message).toBe("row-1");
      expect(await (await csv(request({}))).text()).toContain("row-51");
    });
    it("upserts independently per map and voter and ignores answer votes in accuracy", async () => {
      const up = { analysisId, rating: 1 };
      const down = {
        analysisId,
        rating: -1,
        tags: ["wrong arrow"],
        comment: "Reversed",
      };
      const guest = await vote(request(up));
      expect(guest.status).toBe(200);
      const browser = cookie(guest);
      expect((await vote(request(down, browser))).status).toBe(200);
      expect(
        (await vote(request({ ...down, tags: ["unknown"] }, browser))).status,
      ).toBe(400);
      const url = "http://localhost/api/feedback/repo?analysisId=" + analysisId;
      expect(
        await (
          await read(new Request(url, { headers: { cookie: browser } }))
        ).json(),
      ).toMatchObject({
        rating: -1,
        comment: "Reversed",
        tags: ["wrong arrow"],
      });
      await account();
      expect(await (await read(new Request(url))).json()).toBeNull();
      await vote(request(down));
      await vote(request(up));
      const { eventId } = await (
        await ask(askRequest({ question: "Where?" }))
      ).json();
      expect((await vote(request({ eventId, rating: 1 }))).status).toBe(200);
      expect(await mapAccuracy()).toMatchObject([{ positive: 1, total: 2 }]);
    });
    it("binds guest answer votes to the original cookie and rejects unrelated events", async () => {
      const answer = await ask(askRequest({ ...token, question: "Where?" }));
      expect(answer.status).toBe(200);
      const { eventId } = await answer.json();
      const browser = cookie(answer);
      expect((await vote(request({ eventId, rating: 1 }))).status).toBe(404);
      for (const rating of [1, -1])
        expect((await vote(request({ eventId, rating }, browser))).status).toBe(
          200,
        );
      const pool = await db();
      expect(
        (
          await pool.query(
            "SELECT rating FROM repo_feedback WHERE event_id=$1",
            [eventId],
          )
        ).rows,
      ).toEqual([{ rating: -1 }]);
      await pool.query(
        "UPDATE generation_events SET status='failed' WHERE id=$1",
        [eventId],
      );
      expect(
        (await vote(request({ eventId, rating: 1 }, browser))).status,
      ).toBe(404);
    });
    it("keeps account answer votes private and removes them with history", async () => {
      await account();
      const { eventId } = await (
        await ask(askRequest({ question: "Where?" }))
      ).json();
      const history = await (await ask(askRequest())).json();
      expect(history[0].eventId).toBe(eventId);
      await account("other@example.com");
      expect((await vote(request({ eventId, rating: -1 }))).status).toBe(404);
      await account();
      for (const rating of [1, -1])
        expect((await vote(request({ eventId, rating }))).status).toBe(200);
      await ask(askRequest({ clear: true }));
      expect(
        (await (await db()).query("SELECT * FROM repo_feedback")).rowCount,
      ).toBe(0);
    });
  },
);
