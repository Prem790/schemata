import { vi, it, expect, beforeEach, describe } from "vitest";
import { isolatedDatabase, askRequest } from "./helpers/askDb";
import { db } from "@/lib/db/pool";
import { enqueue, fail } from "@/lib/jobs/queue";
import { POST } from "@/app/api/repos/ask/route";
import { REPO_JOB_KIND, ENGINE_VERSION } from "@/lib/repo/engine";
import { captureServer } from "@/lib/analytics/server";
vi.mock("@/lib/analytics/server", async (actual) => ({
  ...(await actual<typeof import("@/lib/analytics/server")>()),
  captureServer: vi.fn(),
}));
vi.mock("@/lib/session", async (actual) => ({
  ...(await actual<typeof import("@/lib/session")>()),
  currentUser: async () => null,
}));
describe.skipIf(!process.env.TEST_DATABASE_URL)("PostHog outcomes", () => {
  isolatedDatabase();
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    vi.stubEnv("REPO_CHAT_DAILY_CAP", "100");
  });
  it("only captures terminal job failures and sends no raw errors", async () => {
    const { id } = await enqueue(
      REPO_JOB_KIND,
      { distinctId: "guest:trial" },
      { maxAttempts: 2 },
    );
    expect(await fail(id, "provider token PRIVATE")).toBe(true);
    expect(captureServer).not.toHaveBeenCalled();
    await fail(id, "Could not lay out the repository diagram. PRIVATE", {
      final: true,
    });
    expect(captureServer).toHaveBeenCalledExactlyOnceWith(
      "repo_analysis_failed",
      "guest:trial",
      { engine: ENGINE_VERSION, reason: "layout" },
    );
  });
  it("captures Ask results once, excludes reads, and never sends prompts", async () => {
    await (await db()).query("TRUNCATE generation_events CASCADE");
    const ask = () => POST(askRequest({ question: "PRIVATE" }));
    await POST(askRequest());
    expect(captureServer).not.toHaveBeenCalled();
    vi.stubGlobal("fetch", async () => new Response("PRIVATE"));
    expect((await ask()).status).toBe(200);
    vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
    expect((await ask()).status).toBe(422);
    vi.stubEnv("REPO_CHAT_DAILY_CAP", "2");
    expect((await ask()).status).toBe(429);
    const events = vi.mocked(captureServer).mock.calls;
    expect(
      events.map(([event, , p]) => [event, p?.result ?? p?.limit]),
    ).toEqual([
      ["ask_question", "answered"],
      ["ask_question", "no_source"],
      ["limit_hit", "ask_global_daily"],
      ["ask_question", "limited"],
    ]);
    expect(events[0][2]).toMatchObject({
      files: 1,
      signed_in: false,
      length_bucket: "1-80",
    });
    expect(JSON.stringify(events)).not.toContain("PRIVATE");
  });
});
