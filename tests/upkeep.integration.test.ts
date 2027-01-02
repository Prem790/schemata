// Long jobs, restarts, housekeeping, the record of important actions and deleting an account, against a real Postgres.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("upkeep", () => {
  const own = new URL(url ?? "postgres://x/x");
  own.pathname += "_upkeep";
  let pool: typeof import("@/lib/db/pool"), store: typeof import("@/lib/db/store"), queue: typeof import("@/lib/jobs/queue");
  const q = async (sql: string, params: unknown[] = []) => (await (await pool.db()).query(sql, params)).rows;
  const user = async (email: string) => (await q("INSERT INTO users (email, name, email_verified) VALUES ($1, 'T', true) RETURNING id", [email]))[0].id as string;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  beforeAll(async () => {
    const admin = new Pool({ connectionString: url });
    await admin.query(`DROP DATABASE IF EXISTS "${own.pathname.slice(1)}" WITH (FORCE)`);
    await admin.query(`CREATE DATABASE "${own.pathname.slice(1)}"`);
    await admin.end();
    process.env.DATABASE_URL = own.toString();
    process.env.SESSION_SECRET ??= "0123456789abcdef0123456789abcdef";
    pool = await import("@/lib/db/pool");
    store = await import("@/lib/db/store");
    queue = await import("@/lib/jobs/queue");
  });
  afterAll(async () => {
    await pool?.closeDb();
    delete process.env.DATABASE_URL;
  });
  beforeEach(() => q("TRUNCATE users, jobs, generation_events, audit_log, auth_verifications CASCADE"));

  const work = async (handler: () => Promise<unknown>, opts: { heartbeatMs: number }, during: () => Promise<unknown>) => {
    const { runWorker } = await import("@/lib/jobs/worker");
    const stop = new AbortController();
    const done = runWorker({ id: "w1", concurrency: 2, pollMs: 30, signal: stop.signal, handlers: { slow: handler }, ...opts });
    await during();
    stop.abort();
    await done;
  };

  it("does not start a slow job a second time while it is still being worked on", async () => {
    let runs = 0;
    await queue.enqueue("slow", {});
    await work(async () => { runs++; await wait(600); }, { heartbeatMs: 50 }, async () => {
      await wait(200);
      await q("UPDATE jobs SET locked_at = now() - interval '11 minutes'");
      await wait(150);
      expect(await queue.requeueStuck(10)).toBe(0);
      await wait(500);
    });
    expect(runs).toBe(1);
    expect((await q("SELECT status FROM jobs"))[0].status).toBe("done");
  });

  it("a worker that starts again picks up its own cut-off job at once, and gives up on one that keeps crashing it", async () => {
    await queue.enqueue("slow", {}, { dedupeKey: "a" });
    await queue.enqueue("slow", {}, { dedupeKey: "b" });
    await q("UPDATE jobs SET status = 'running', locked_by = 'w1', locked_at = now(), attempts = CASE dedupe_key WHEN 'a' THEN 1 ELSE 3 END");
    let runs = 0;
    await work(async () => { runs++; }, { heartbeatMs: 1000 }, () => wait(300));
    expect(runs).toBe(1);
    expect((await q("SELECT dedupe_key, status FROM jobs ORDER BY 1")).map((r) => r.status)).toEqual(["done", "failed"]);
  });

  it("survives a dropped database connection", async () => {
    await q("SELECT 1");
    const admin = new Pool({ connectionString: url });
    await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1", [own.pathname.slice(1)]);
    await admin.end();
    await wait(100); // without its listener the pool would end this process here
    expect(await q("SELECT 1 AS ok")).toEqual([{ ok: 1 }]);
  });

  it("closes cut-off designs and erases old addresses, actions and codes", async () => {
    const u = await user("ana@x.test");
    const c = await store.createConversation(u, "t");
    const old = await store.createVersion(c, "p", ["class"], "1");
    const now = await store.createVersion(c, "p", ["class"], "1");
    await q("UPDATE versions SET created_at = now() - interval '1 hour' WHERE id = $1", [old.id]);
    await q("INSERT INTO generation_events (ip, started_at) VALUES ('1.1.1.1', now() - interval '31 days'), ('2.2.2.2', now() - interval '29 days'), ('3.3.3.3', now())");
    await q("INSERT INTO audit_log (action, at) VALUES ('signed_in', now() - interval '91 days'), ('signed_in', now())");
    await q("INSERT INTO auth_verifications (id, identifier, value, expires_at) VALUES (gen_random_uuid(), 'old', 'x', now() - interval '1 day'), (gen_random_uuid(), 'new', 'x', now() + interval '5 minutes')");
    const { tidy } = await import("@/lib/db/tidy");
    await tidy();
    expect((await q("SELECT id, status FROM versions ORDER BY version_no")).map((r) => r.status)).toEqual(["failed", "running"]);
    expect(now.versionNo).toBe(2);
    expect((await q("SELECT ip FROM generation_events ORDER BY started_at")).map((r) => r.ip)).toEqual([null, "2.2.2.2", "3.3.3.3"]);
    expect((await q("SELECT count(*)::int AS open FROM generation_events WHERE finished_at IS NULL"))[0].open).toBe(1);
    expect(await q("SELECT 1 FROM audit_log")).toHaveLength(1);
    expect((await q("SELECT identifier FROM auth_verifications")).map((r) => r.identifier)).toEqual(["new"]);
  });

  it("deleting an account leaves no id or email behind, and touches nobody else", async () => {
    const [ana, xana] = [await user("ana@x.test"), await user("x-ana@x.test")];
    for (const [id, email] of [[ana, "ana@x.test"], [xana, "x-ana@x.test"]]) {
      await queue.enqueue("slow", { distinctId: id });
      await q("INSERT INTO auth_verifications (id, identifier, value, expires_at) VALUES (gen_random_uuid(), $1, 'x', now() + interval '5 minutes')", [`forget-password-otp-${email}`]);
    }
    const { recordAction, auditWho } = await import("@/lib/db/audit");
    await recordAction("signed_in", { userId: ana, email: "ana@x.test", ip: "1.1.1.1" });
    expect(await store.deleteUser(ana)).toBe(true);
    await recordAction("account_deleted", { email: "Ana@x.test" });
    const tables = (await q("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")).map((r) => r.tablename as string);
    for (const t of tables) expect(await q(`SELECT 1 FROM ${t} x WHERE x::text LIKE '%' || $1 || '%' OR x::text ~ '(^|[^-])ana@x'`, [ana]), t).toEqual([]);
    expect((await q("SELECT count(*)::int AS n FROM auth_verifications"))[0].n).toBe(1);
    expect((await q("SELECT payload->>'distinctId' AS d FROM jobs ORDER BY created_at")).map((r) => r.d)).toEqual(["deleted", xana]);
    expect((await q("SELECT DISTINCT who FROM audit_log")).map((r) => r.who)).toEqual([auditWho("ana@x.test")]);
  });
});
