import { beforeEach, describe, expect, it, vi } from "vitest";

const github = vi.hoisted(() => ({ sha: {} as Record<string, string>, busy: false, broken: "" }));
vi.mock("@/lib/github/repo", async (original) => {
  const { GitHubBusyError, RepoUnavailableError } = await import("@/lib/github/client");
  return {
    ...(await original<object>()),
    fetchRepoInfo: async (owner: string, name: string) => {
      if (github.busy) throw new GitHubBusyError();
      if (github.broken === `${owner}/${name}`) throw new Error("connection reset");
      if (github.sha[`${owner}/${name}`] === "gone") throw new RepoUnavailableError();
      return { info: { owner, name, description: "", stars: 100, defaultBranch: "main", private: false }, etag: null };
    },
    fetchHeadSha: async (owner: string, name: string) => ({ sha: github.sha[`${owner}/${name}`] ?? "a".repeat(40), etag: null }),
  };
});

import { dailySpend, latestDailyMaps, nextDailyRepos } from "@/lib/db/dailyMaps";
import { db } from "@/lib/db/pool";
import { findRepo } from "@/lib/db/repos";
import { DAILY_MARK, DAILY_REPOS, dailyMaps, localTime } from "@/lib/repo/daily";
import { ENGINE_VERSION } from "@/lib/repo/engine";
import { SHOWCASE_MAPS, SHOWCASE_REPO } from "@/lib/showcase/list";
import { isolatedDatabase } from "./helpers/askDb";

const at = (day: number, utc: string) => new Date(`2027-01-0${day}T${utc}:00Z`);

describe("the morning list", () => {
  it("has 30 repositories, each once, with everything the homepage shows first", () => {
    expect(new Set(DAILY_REPOS.map((r) => r.toLowerCase())).size).toBe(30);
    expect(DAILY_REPOS.slice(0, 4).sort()).toEqual([SHOWCASE_REPO, ...SHOWCASE_MAPS.map((m) => m.slug)].filter((v, i, a) => a.indexOf(v) === i).sort());
  });
  it("counts days and hours in India", () => {
    expect(localTime(at(4, "02:29"))).toEqual({ day: "2027-01-04", hour: 7 });
    expect(localTime(at(4, "02:30"))).toEqual({ day: "2027-01-04", hour: 8 });
    expect(localTime(at(4, "18:30"))).toEqual({ day: "2027-01-05", hour: 0 });
  });
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("the morning run", () => {
  isolatedDatabase();
  const q = async (sql: string, v: unknown[] = []) => (await (await db()).query(sql, v)).rows;
  /** What the worker does with the waiting map: saves it, or fails. */
  const finish = async (ok = true, cost = 0.05) => {
    const [job] = await q("SELECT * FROM jobs WHERE status = 'queued'");
    await q("UPDATE jobs SET status = $2, finished_at = now() WHERE id = $1", [job.id, ok ? "done" : "failed"]);
    await q("UPDATE generation_events SET finished_at = now(), status = $3, cost_usd = $2, llm_calls = 3 WHERE id = $1", [job.event_id, cost, ok ? "ok" : "error"]);
    if (ok) await q("INSERT INTO repo_analyses (repo_id, sha, graph, engine_version) VALUES ($1, $2, '{}', $3)", [job.payload.repoId, job.payload.sha, ENGINE_VERSION]);
    return job;
  };
  const runAll = async (now: Date) => {
    let made = 0;
    for (let i = 0; i < 40; i++) {
      const step = await dailyMaps(now);
      if (step !== "started") return { step, made };
      made++;
      await finish();
    }
    throw new Error("never ended");
  };

  beforeEach(async () => {
    vi.stubEnv("DAILY_MAPS_USD", "5");
    vi.stubEnv("SPEND_CAP_USD_PER_DAY", "50");
    Object.assign(github, { sha: {}, busy: false, broken: "" });
    await q("TRUNCATE daily_maps, jobs, generation_events, repos CASCADE");
  });

  it("stays off without a budget, and waits for 8 am", async () => {
    vi.stubEnv("DAILY_MAPS_USD", "0");
    expect(await dailyMaps(at(4, "05:00"))).toBe("off");
    vi.stubEnv("DAILY_MAPS_USD", "");
    expect(await dailyMaps(at(4, "05:00"))).toBe("off"); // not production
    vi.stubEnv("DAILY_MAPS_USD", "5");
    expect(await dailyMaps(at(4, "02:00"))).toBe("early");
    expect(await q("SELECT 1 FROM jobs")).toHaveLength(0);
  });

  it("maps all 30 one at a time, then only the one with new commits the next day", async () => {
    expect(await dailyMaps(at(4, "03:00"))).toBe("started");
    expect(await dailyMaps(at(4, "03:01"))).toBe("busy");
    expect((await q("SELECT payload FROM jobs"))[0].payload.repoId).toBe((await findRepo("psf", "requests"))!.id);
    await finish();
    expect(await runAll(at(4, "03:02"))).toEqual({ step: "done", made: 29 });
    expect(await runAll(at(4, "12:00"))).toEqual({ step: "done", made: 0 });
    github.sha["gin-gonic/gin"] = "b".repeat(40);
    expect(await runAll(at(4, "13:00"))).toEqual({ step: "done", made: 0 }); // new commits after 8 wait for the button
    expect(await runAll(at(5, "03:00"))).toEqual({ step: "done", made: 1 });
    const rows = await latestDailyMaps();
    expect(rows).toHaveLength(30);
    expect(rows.filter((r) => r.outcome === "made").map((r) => r.repo)).toEqual(["gin-gonic/gin"]);
  });

  it("stops at its budget, and the ones left out come first the next day", async () => {
    vi.stubEnv("DAILY_MAPS_USD", "0.2");
    const first = await runAll(at(4, "03:00"));
    expect(first.step).toBe("budget");
    expect(first.made).toBeGreaterThanOrEqual(3);
    expect(await dailySpend(DAILY_MARK, 0.05)).toBeLessThanOrEqual(0.2);
    expect((await nextDailyRepos("2027-01-05", DAILY_REPOS))[0]).toBe(DAILY_REPOS[first.made]);
  });

  it("waits when the whole site's budget is used up", async () => {
    vi.stubEnv("SPEND_CAP_USD_PER_DAY", "0.01");
    expect(await dailyMaps(at(4, "03:00"))).toBe("budget");
    expect(await q("SELECT 1 FROM daily_maps")).toHaveLength(0);
  });

  it("waits while GitHub is busy, and goes past a repository that is gone or can't be reached", async () => {
    github.busy = true;
    expect(await dailyMaps(at(4, "03:00"))).toBe("github_busy");
    expect(await q("SELECT 1 FROM daily_maps")).toHaveLength(0);
    github.busy = false;
    github.sha["psf/requests"] = "gone";
    github.broken = "expressjs/express";
    expect(await runAll(at(4, "03:05"))).toEqual({ step: "github_busy", made: 28 });
    github.broken = "";
    expect(await runAll(at(4, "03:06"))).toEqual({ step: "done", made: 1 });
  });

  it("gives up on a commit that failed three mornings", async () => {
    for (const day of [4, 5, 6]) {
      expect(await dailyMaps(at(day, "03:00"))).toBe("started");
      const job = await finish(false, 0);
      expect(job.payload.repoId).toBe((await findRepo("psf", "requests"))!.id);
    }
    expect(await dailyMaps(at(7, "03:00"))).toBe("started");
    expect((await q("SELECT repo, outcome FROM daily_maps WHERE day = '2027-01-07' ORDER BY at"))[0]).toEqual({ repo: "psf/requests", outcome: "failed" });
  });
});
