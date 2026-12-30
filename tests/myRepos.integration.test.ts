import { describe, expect, it } from "vitest";
import { db } from "@/lib/db/pool";
import { listUserRepos } from "@/lib/db/repos";
import { isolatedDatabase } from "./helpers/askDb";

describe.skipIf(!process.env.TEST_DATABASE_URL)("the sidebar's repositories", () => {
  isolatedDatabase();
  it("lists what this person mapped or asked about, newest first, once each, and only with a map", async () => {
    const pool = await db();
    const one = async (sql: string, params: unknown[] = []) => (await pool.query<{ id: string }>(sql, params)).rows[0].id;
    const user = (email: string) => one("INSERT INTO users(email) VALUES ($1) RETURNING id", [email]);
    const [me, other] = [await user("me@example.com"), await user("other@example.com")];
    const repo = async (name: string, mapped = true) => {
      const id = await one("INSERT INTO repos(owner,name,latest_sha) VALUES ('acme',$1,'abc') RETURNING id", [name]);
      if (mapped) await pool.query("INSERT INTO repo_analyses(repo_id,sha,graph) VALUES ($1,'abc','{}')", [id]);
      return id;
    };
    const run = async (userId: string, repoId: string, hoursAgo: number) => {
      const event = await one("INSERT INTO generation_events(user_id,ip,kind,started_at) VALUES ($1,'1.1.1.1','repo',now()-make_interval(hours=>$2)) RETURNING id", [userId, hoursAgo]);
      await pool.query("INSERT INTO jobs(kind,payload,status,event_id) VALUES ('repo_analysis',$1,'done',$2)", [JSON.stringify({ repoId, sha: "abc" }), event]);
    };
    const [older, asked, failed, theirs] = [await repo("older"), await repo("asked"), await repo("failed", false), await repo("theirs")];
    await run(me, older, 5);
    await run(me, older, 9);
    await run(me, failed, 1);
    await run(other, theirs, 1);
    const question = await one("INSERT INTO generation_events(user_id,ip,kind) VALUES ($1,'1.1.1.1','repo_chat') RETURNING id", [me]);
    await pool.query("INSERT INTO repo_answers(event_id,user_id,repo_id,sha,question,answer) VALUES ($1,$2,$3,'abc','q','{}')", [question, me, asked]);

    expect((await listUserRepos(me)).map((r) => r.name)).toEqual(["asked", "older"]);
    expect((await listUserRepos(me, 1)).map((r) => r.name)).toEqual(["asked"]);
    expect((await listUserRepos(other)).map((r) => r.name)).toEqual(["theirs"]);
  });
});
