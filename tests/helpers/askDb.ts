import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { beforeAll, afterAll, vi } from "vitest";
import { db, closeDb } from "@/lib/db/pool";
import { ENGINE_VERSION } from "@/lib/repo/engine";
export const repo = { owner: "Example", name: "library", sha: "a".repeat(40) };
export function isolatedDatabase() {
  const name = "test_" + randomUUID().replaceAll("-", "");
  const admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  let created = false;
  beforeAll(async () => {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    await admin.query("CREATE DATABASE " + name);
    created = true;
    url.pathname = "/" + name;
    vi.stubEnv("DATABASE_URL", url.href);
    vi.stubEnv("LLM_PROVIDER", "mock");
    vi.stubEnv("LLM_PRICES", "mock-model=1/2");
    const pool = await db();
    await pool.query(
      `WITH r AS (INSERT INTO repos(owner,name,latest_sha,last_checked_at) VALUES($1,$2,$3,now()) RETURNING id)
INSERT INTO repo_analyses(repo_id,sha,graph,engine_version) SELECT id,$3,$4,$5 FROM r`,
      [
        repo.owner,
        repo.name,
        repo.sha,
        { parts: [{ main: "src/index.ts", paths: [] }], summary: "Sample" },
        ENGINE_VERSION,
      ],
    );
  });
  afterAll(async () => {
    if (created) {
      await closeDb();
      await admin.query("DROP DATABASE " + name);
    }
    await admin.end();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
}
export const askRequest = (extra: object = {}) =>
  new Request("http://localhost/api/repos/ask", {
    method: "POST",
    headers: { "content-type": "application/json", "x-real-ip": "192.0.2.1" },
    body: JSON.stringify({ ...repo, ...extra }),
  });
