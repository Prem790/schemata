import { Pool, type PoolClient } from "pg";
import { config } from "@/lib/config";
import { reportProblem } from "@/lib/problems";
import { MIGRATIONS } from "./migrations";

// Keep one pool (and one migration run) per process, also across Next.js dev hot reloads.
const g = globalThis as unknown as { __umlPool?: Pool; __umlMigrated?: Promise<void> };

/** True when DATABASE_URL is set. Without it the app still generates diagrams, it just doesn't save them. */
export function dbEnabled(): boolean {
  return Boolean(config.databaseUrl);
}

function pool(): Pool {
  if (!g.__umlPool) {
    g.__umlPool = new Pool({ connectionString: config.databaseUrl, max: 5, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000 });
    // A connection can drop at any time (a database restart). Without these listeners Node.js stops the whole process;
    // with them the pool simply opens a new one for the next query.
    const dropped = (err: Error) => reportProblem("database", "connection dropped", err);
    g.__umlPool.on("error", dropped);
    g.__umlPool.on("connect", (client) => client.on("error", () => {}));
  }
  return g.__umlPool;
}

/** A ready-to-use pool: migrations have been applied before this resolves. */
export async function db(): Promise<Pool> {
  if (!dbEnabled()) throw new Error("DATABASE_URL is not set.");
  g.__umlMigrated ??= migrate(pool()).catch((err) => {
    g.__umlMigrated = undefined; // retry on the next call instead of caching the failure
    throw err;
  });
  await g.__umlMigrated;
  return pool();
}

async function applied(client: PoolClient): Promise<Set<string>> {
  const { rows: [t] } = await client.query<{ found: boolean }>("SELECT to_regclass('schema_migrations') IS NOT NULL AS found");
  if (!t.found) return new Set();
  const { rows } = await client.query<{ id: string }>("SELECT id FROM schema_migrations");
  return new Set(rows.map((r) => r.id));
}

async function migrate(p: Pool): Promise<void> {
  const client: PoolClient = await p.connect();
  let locked = false;
  try {
    // In production scripts/migrate.ts has already done the work, and the app's own database user may not change
    // tables. So look first, and only change something when there is something to change.
    const before = await applied(client);
    if (MIGRATIONS.every((m) => before.has(m.id))) return;
    // Advisory lock so two server instances starting together don't race.
    await client.query("SELECT pg_advisory_lock(727274)");
    locked = true;
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    const done = await applied(client);
    for (const m of MIGRATIONS) {
      if (done.has(m.id)) continue;
      await client.query("BEGIN");
      try {
        await client.query(m.sql);
        await client.query("INSERT INTO schema_migrations (id) VALUES ($1)", [m.id]);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${m.id} failed: ${(err as Error).message}`);
      }
    }
  } finally {
    if (locked) await client.query("SELECT pg_advisory_unlock(727274)").catch(() => {});
    client.release();
  }
}

/** Is the database reachable (for /api/health)? */
export async function dbHealthy(): Promise<boolean> {
  if (!dbEnabled()) return false;
  try {
    await (await db()).query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}

/** For tests: close the pool so the process can exit. */
export async function closeDb(): Promise<void> {
  await g.__umlPool?.end();
  g.__umlPool = undefined;
  g.__umlMigrated = undefined;
}
