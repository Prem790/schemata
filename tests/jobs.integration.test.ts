// The job queue, the worker loop and the repository-analysis limits, against a real Postgres when TEST_DATABASE_URL
// is set (skipped otherwise). Uses its own database next to TEST_DATABASE_URL's.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("jobs and repo limits (integration)", () => {
  let pool: typeof import("@/lib/db/pool");
  let store: typeof import("@/lib/db/store");
  let queue: typeof import("@/lib/jobs/queue");
  let worker: typeof import("@/lib/jobs/worker");
  let rl: typeof import("@/lib/db/rateLimit");
  const q = async (sql: string, params: unknown[] = []) => (await (await pool.db()).query(sql, params)).rows;

  beforeAll(async () => {
    const jobsUrl = new URL(url!);
    jobsUrl.pathname += "_jobs";
    const admin = new Pool({ connectionString: url });
    await admin.query(`CREATE DATABASE "${jobsUrl.pathname.slice(1)}"`).catch(() => {});
    await admin.end();
    const reset = new Pool({ connectionString: jobsUrl.toString() });
    await reset.query(
      "DROP TABLE IF EXISTS daily_maps, audit_log, site_feedback, repo_feedback, spend_alerts, repo_answers, jobs, repo_analyses, repos, llm_calls, share_links, auth_verifications, auth_accounts, auth_sessions, generation_events, feedback, diagrams, versions, conversations, users, schema_migrations CASCADE",
    );
    await reset.end();
    process.env.DATABASE_URL = jobsUrl.toString();
    pool = await import("@/lib/db/pool");
    store = await import("@/lib/db/store");
    queue = await import("@/lib/jobs/queue");
    worker = await import("@/lib/jobs/worker");
    rl = await import("@/lib/db/rateLimit");
  });
  afterAll(async () => {
    await pool?.closeDb();
    delete process.env.DATABASE_URL;
  });
  beforeEach(async () => {
    await q("DELETE FROM jobs");
    await q("DELETE FROM generation_events");
  });

  it("shares one job between requests with the same key while it is queued or running", async () => {
    const a = await queue.enqueue("t", { n: 1 }, { dedupeKey: "repo:a/b@1" });
    const b = await queue.enqueue("t", { n: 2 }, { dedupeKey: "repo:a/b@1" });
    expect(b).toEqual({ id: a.id, existing: true });
    const job = await queue.claim("w1", ["t"]);
    await queue.complete(job!.id, { ok: true });
    // Once finished, the same key makes a new job (e.g. a later refresh).
    const c = await queue.enqueue("t", {}, { dedupeKey: "repo:a/b@1" });
    expect(c.existing).toBe(false);
    expect((await queue.getJob(a.id))?.result).toEqual({ ok: true });
  });

  it("never gives the same job to two workers", async () => {
    for (let i = 0; i < 10; i++) await queue.enqueue("t", { i });
    const claims = await Promise.all(Array.from({ length: 16 }, (_, i) => queue.claim(`w${i}`, ["t"])));
    const ids = claims.filter(Boolean).map((j) => j!.id);
    expect(ids).toHaveLength(10);
    expect(new Set(ids).size).toBe(10);
    expect(await queue.claim("w", ["t"])).toBeNull();
    expect(await queue.claim("w", ["other"])).toBeNull();
  });

  it("retries a failed job after a growing wait, then fails it for good", async () => {
    const { id } = await queue.enqueue("t", {}, { maxAttempts: 2 });
    await queue.claim("w", ["t"]);
    expect(await queue.fail(id, "first")).toBe(true);
    const [row] = await q("SELECT status, run_after > now() + interval '20 seconds' AS later FROM jobs WHERE id = $1", [id]);
    expect(row).toEqual({ status: "queued", later: true });
    expect(await queue.claim("w", ["t"])).toBeNull(); // not before run_after
    await q("UPDATE jobs SET run_after = now() WHERE id = $1", [id]);
    expect((await queue.claim("w", ["t"]))?.attempts).toBe(2);
    expect(await queue.fail(id, "second")).toBe(false);
    expect(await queue.getJob(id)).toMatchObject({ status: "failed", error: "second" });
    // An error a retry can't fix fails at once.
    const p = await queue.enqueue("t", {}, { maxAttempts: 3 });
    await queue.claim("w", ["t"]);
    expect(await queue.fail(p.id, "private repository", { final: true })).toBe(false);
  });

  it("puts back jobs a dead worker left running, and a stopping worker's jobs", async () => {
    const a = await queue.enqueue("t", {});
    await queue.claim("dead", ["t"]);
    await q("UPDATE jobs SET locked_at = now() - interval '11 minutes' WHERE id = $1", [a.id]);
    expect(await queue.requeueStuck(10)).toBe(1);
    const again = await queue.claim("w2", ["t"]);
    expect(again?.id).toBe(a.id);
    expect(await queue.requeueMine("w2")).toBe(1);
    expect(await queue.getJob(a.id)).toMatchObject({ status: "queued", attempts: 1 }); // a stop isn't a failed attempt
  });

  it("fails a stuck job for good once its attempts are used, instead of retrying it forever", async () => {
    const u = await store.upsertUser("jobs-stuck@example.com");
    const start = await rl.startRepoAnalysis({ userId: u.id, guestId: null }, "9.9.9.8");
    if (!start.ok) throw new Error(start.message);
    const { id } = await queue.enqueue("t", {}, { maxAttempts: 1, eventId: start.eventId });
    await queue.claim("crashed", ["t"]);
    await q("UPDATE jobs SET locked_at = now() - interval '11 minutes' WHERE id = $1", [id]);
    expect(await queue.requeueStuck(10)).toBe(0);
    expect(await queue.getJob(id)).toMatchObject({ status: "failed", error: "The worker stopped while running this job." });
    const [e] = await q("SELECT status FROM generation_events WHERE id = $1", [start.eventId]);
    expect(e.status).toBe("failed");
  });

  it("ignores updates from a worker that no longer holds the job", async () => {
    const { id } = await queue.enqueue("t", {});
    await queue.claim("new-owner", ["t"]);
    await queue.setProgress(id, "stale progress", "old-owner");
    expect(await queue.complete(id, { from: "old" }, "old-owner")).toBe(false);
    expect(await queue.fail(id, "old failure", { workerId: "old-owner" })).toBe(false);
    expect(await queue.getJob(id)).toMatchObject({ status: "running", progress: null, error: null });
    await queue.setProgress(id, "mine", "new-owner");
    expect((await queue.getJob(id))?.progress).toBe("mine");
    expect(await queue.complete(id, { from: "new" }, "new-owner")).toBe(true);
    expect(await queue.getJob(id)).toMatchObject({ status: "done", result: { from: "new" } });
  });

  it("retries only errors a retry can fix", async () => {
    const jobs = {
      busy: await queue.enqueue("busy", {}, { maxAttempts: 3 }),
      bad: await queue.enqueue("bad", {}, { maxAttempts: 3 }),
    };
    const stop = new AbortController();
    const done = worker.runWorker({
      id: "retry-worker",
      concurrency: 2,
      pollMs: 20,
      signal: stop.signal,
      onError: () => {},
      handlers: {
        busy: async () => {
          throw new Error("OpenAI error 503: overloaded");
        },
        bad: async () => {
          throw new Error("The diagram didn't check out: unknown part");
        },
      },
    });
    for (let t = 0; t < 100; t++) {
      const [r] = await q("SELECT count(*)::int AS n FROM jobs WHERE attempts > 0 AND status <> 'running'");
      if (r.n === 2) break;
      await new Promise((res) => setTimeout(res, 20));
    }
    stop.abort();
    await done;
    expect((await queue.getJob(jobs.busy.id))?.status).toBe("queued");
    expect((await queue.getJob(jobs.bad.id))?.status).toBe("failed");
  });

  it("closes the run's limit event with the job's outcome", async () => {
    const u = await store.upsertUser("jobs-event@example.com");
    const start = await rl.startRepoAnalysis({ userId: u.id, guestId: null }, "9.9.9.9");
    if (!start.ok) throw new Error(start.message);
    const { id } = await queue.enqueue("t", {}, { eventId: start.eventId, maxAttempts: 1 });
    await queue.claim("w", ["t"]);
    await queue.fail(id, "boom");
    const [e] = await q("SELECT kind, status, finished_at IS NOT NULL AS finished FROM generation_events WHERE id = $1", [start.eventId]);
    expect(e).toEqual({ kind: "repo", status: "failed", finished: true });
  });

  it("runs jobs with at most `concurrency` at once, and stops cleanly", async () => {
    for (let i = 0; i < 5; i++) await queue.enqueue("slow", { i });
    await queue.enqueue("broken", {}, { maxAttempts: 1 });
    let now = 0;
    let max = 0;
    const errors: unknown[] = [];
    const stop = new AbortController();
    const done = worker.runWorker({
      id: "test-worker",
      concurrency: 2,
      pollMs: 50,
      signal: stop.signal,
      onError: (e) => errors.push(e),
      handlers: {
        slow: async (job, ctx) => {
          now++;
          max = Math.max(max, now);
          await ctx.progress("working");
          await new Promise((r) => setTimeout(r, 80));
          now--;
          return { i: (job.payload as { i: number }).i };
        },
        broken: async () => {
          throw new Error("handler crashed");
        },
      },
    });
    for (let t = 0; t < 100; t++) {
      const [r] = await q("SELECT count(*)::int AS n FROM jobs WHERE status IN ('done', 'failed')");
      if (r.n === 6) break;
      await new Promise((res) => setTimeout(res, 50));
    }
    stop.abort();
    await done;
    expect(max).toBe(2);
    const rows = await q("SELECT kind, status FROM jobs ORDER BY kind");
    expect(rows.filter((r) => r.kind === "slow").every((r) => r.status === "done")).toBe(true);
    expect(rows.find((r) => r.kind === "broken")?.status).toBe("failed");
    expect(errors).toHaveLength(1);
  });

  it("puts a job back when the worker stops before it finishes", async () => {
    const { id } = await queue.enqueue("hang", {});
    const stop = new AbortController();
    const done = worker.runWorker({
      id: "stopping-worker",
      concurrency: 1,
      pollMs: 20,
      graceMs: 50,
      signal: stop.signal,
      handlers: { hang: (_job, ctx) => new Promise((r) => ctx.signal.addEventListener("abort", r)) },
    });
    for (let t = 0; t < 50 && (await queue.getJob(id))?.status !== "running"; t++) await new Promise((r) => setTimeout(r, 20));
    stop.abort();
    await done;
    expect(await queue.getJob(id)).toMatchObject({ status: "queued", attempts: 0 });
  });

  describe("repository analysis limits", () => {
    const env = { ...process.env };
    beforeAll(() => {
      Object.assign(process.env, { RATE_REPO_USER_PER_DAY: "2", RATE_REPO_GUEST_PER_DAY: "1", RATE_REPO_GUEST_IP_PER_DAY: "2", RATE_REPO_GLOBAL_PER_DAY: "4" });
    });
    afterAll(() => {
      for (const k of ["RATE_REPO_USER_PER_DAY", "RATE_REPO_GUEST_PER_DAY", "RATE_REPO_GUEST_IP_PER_DAY", "RATE_REPO_GLOBAL_PER_DAY"]) {
        if (env[k] === undefined) delete process.env[k];
        else process.env[k] = env[k];
      }
    });

    it("limits users, guests, networks and the whole app, separately from designs", async () => {
      const u = await store.upsertUser("repo-limits@example.com");
      const mine = () => rl.startRepoAnalysis({ userId: u.id, guestId: null }, "1.2.3.4");
      expect((await mine()).ok).toBe(true);
      expect((await mine()).ok).toBe(true);
      const third = await mine();
      expect(!third.ok && third.code).toBe("repo_user_daily");

      // Designs don't use up repository analyses, and the other way round.
      expect((await rl.startGeneration(u.id, "1.2.3.4", false)).ok).toBe(true);
      expect((await rl.userUsage(u.id)).used).toBe(1);

      const g1 = crypto.randomUUID();
      expect((await rl.startRepoAnalysis({ userId: null, guestId: g1 }, "5.6.7.8")).ok).toBe(true);
      const again = await rl.startRepoAnalysis({ userId: null, guestId: g1 }, "5.6.7.8");
      expect(!again.ok && again.code).toBe("repo_guest_daily");
      // A new guest id on the same network (cleared cookies): allowed once more, then the network limit.
      expect((await rl.startRepoAnalysis({ userId: null, guestId: crypto.randomUUID() }, "5.6.7.8")).ok).toBe(true);
      // The app-wide cap (4) is now reached for everyone.
      const capped = await rl.startRepoAnalysis({ userId: null, guestId: crypto.randomUUID() }, "9.9.9.1");
      expect(!capped.ok && capped.code).toBe("repo_global_daily");
      // Guest design limits are untouched by repository analyses.
      expect((await rl.guestUsage(g1, "5.6.7.8")).used).toBe(0);
    });
  });
});
