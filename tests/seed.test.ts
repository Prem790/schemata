import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { analysisQuality, parseSeedList, seedPlan, seedRepos } from "@/lib/repo/seed";
import { layoutGraph } from "@/lib/repo/layout";
import { opticsGraphV3 } from "./fixtures/opticsGraphV3";
import { ENGINE_VERSION, REPO_JOB_KIND } from "@/lib/repo/engine";
const mocks = vi.hoisted(() => ({
  checkRepo: vi.fn(),
  analysisFor: vi.fn(),
  servedAnalysis: vi.fn(),
  startUncountedRepoRun: vi.fn(),
  activeJob: vi.fn(),
  enqueue: vi.fn(),
  deleteEvent: vi.fn(),
  getJob: vi.fn(),
  saveAnalysis: vi.fn(),
}));
vi.mock("@/lib/repo/check", () => mocks);
vi.mock("@/lib/db/repos", () => mocks);
vi.mock("@/lib/db/rateLimit", () => mocks);
vi.mock("@/lib/jobs/queue", () => mocks);
const cached = { graph: { parts: [{}, {}] }, layout: null, isMock: false };
const repo = { id: "sample", latestSha: "a".repeat(40) };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.checkRepo.mockResolvedValue({ ok: true, stale: false, repo });
  mocks.startUncountedRepoRun.mockResolvedValue({
    ok: true,
    eventId: "reservation",
  });
  mocks.enqueue.mockResolvedValue({ id: "job", existing: false });
  mocks.getJob.mockResolvedValue({
    status: "done",
    result: { skipped: "too_big", reason: "Archive exceeds cap" },
  });
});
it("parses comments, CRLF and canonical aliases, rejects invalid input", () => {
  expect(
    parseSeedList(
      "# Test\r\nOrg/Example # comment\r\norg/example.git\nhttps://github.com/abc/def",
    ),
  ).toEqual(["Org/Example", "abc/def"]);
  expect(() => parseSeedList("bad")).toThrow(/line 1/);
  expect(
    parseSeedList(readFileSync("scripts/seed-repos.txt", "utf8")),
  ).toHaveLength(100);
});
it("estimates the full plan without fetching or queueing", () => {
  const plan = seedPlan(["a/b", "a/c", "a/d"], 0.013);
  expect(plan.estimatedUsd).toBe(0.039);
  expect(plan.rows.every((r) => r.status === "planned")).toBe(true);
  expect(mocks.checkRepo).not.toHaveBeenCalled();
  expect(mocks.enqueue).not.toHaveBeenCalled();
});
it("verifies the current commit and skips a matching engine before reserving", async () => {
  mocks.analysisFor.mockResolvedValue(cached);
  expect(await seedRepos(["one/two"])).toMatchObject([
    { status: "cached", parts: 2, usd: 0 },
  ]);
  expect(mocks.checkRepo).toHaveBeenCalledWith("one", "two", { force: true });
  expect(mocks.analysisFor).toHaveBeenCalledWith(
    repo.id,
    repo.latestSha,
    ENGINE_VERSION,
  );
  expect(mocks.startUncountedRepoRun).not.toHaveBeenCalled();
});
it("does not enqueue stale GitHub heads", async () => {
  mocks.checkRepo.mockResolvedValue({ ok: true, stale: true, repo });
  expect(await seedRepos(["a/b"])).toMatchObject([{ status: "failed" }]);
  expect(mocks.enqueue).not.toHaveBeenCalled();
});
it("requests size skipping and stops cleanly at the budget", async () => {
  mocks.startUncountedRepoRun
    .mockResolvedValueOnce({ ok: true, eventId: "first" })
    .mockResolvedValue({ ok: false, code: "spend_daily", message: "budget" });
  const result = await seedRepos(["a/b", "a/c", "a/d"], 1);
  expect(result.map((r) => r.status)).toEqual(["skipped", "budget"]);
  expect(mocks.enqueue).toHaveBeenCalledExactlyOnceWith(
    REPO_JOB_KIND,
    expect.objectContaining({
      skipOversized: true,
      engineVersion: ENGINE_VERSION,
      sha: repo.latestSha,
    }),
    expect.objectContaining({ eventId: "first" }),
  );
  expect(mocks.checkRepo).toHaveBeenCalledTimes(2);
});
it("bounds concurrency and releases duplicate reservations", async () => {
  let active = 0,
    peak = 0;
  mocks.enqueue.mockImplementation(async () => {
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active--;
    return { existing: true, id: "other" };
  });
  const rows = await seedRepos(["a/b", "b/c", "c/d", "d/e"]);
  expect(peak).toBe(2);
  expect(rows).toHaveLength(4);
  expect(mocks.deleteEvent).toHaveBeenCalledTimes(4);
});
it("attaches to an existing job without reserving twice", async () => {
  mocks.activeJob.mockResolvedValue({ id: "job" });
  mocks.analysisFor.mockResolvedValueOnce(null).mockResolvedValueOnce(cached);
  mocks.getJob.mockResolvedValue({ status: "done" });
  expect(await seedRepos(["a/b"])).toMatchObject([
    { status: "shared", parts: 2 },
  ]);
  expect(mocks.startUncountedRepoRun).not.toHaveBeenCalled();
});
it("records job failures and releases a reservation on queue errors", async () => {
  mocks.enqueue.mockRejectedValueOnce(new Error("queue unavailable"));
  mocks.getJob.mockResolvedValue({ status: "failed", error: "no source" });
  const rows = await seedRepos(["a/b", "b/c"], 1);
  expect(rows).toMatchObject([
    { status: "failed", reason: "queue unavailable" },
    { status: "failed", reason: "no source" },
  ]);
  expect(mocks.deleteEvent).toHaveBeenCalledWith("reservation");
});

describe("best of two", async () => {
  // Same commit, two runs: "good" is the fixture graph; "worse" also has a box nothing connects to.
  const graph = structuredClone(opticsGraphV3) as never as { parts: { id: string; kind: string; group: string }[] };
  const layout = await layoutGraph(structuredClone(opticsGraphV3) as never);
  const good = { graph, layout, insights: { flows: [] }, isMock: false, readStats: {}, notes: [], model: "m", facts: null, engineVersion: ENGINE_VERSION, totalMs: 1, costUsd: 0.01 };
  const worse = { ...good, graph: { ...graph, parts: [...graph.parts, { id: "orphan", label: "Orphan", kind: "code", group: graph.parts[1].group, description: "", paths: [] }] } };
  beforeEach(() => mocks.getJob.mockResolvedValue({ status: "done" }));

  it("scores the stranded box as worse", () => {
    expect(analysisQuality(worse as never).score).toBeGreaterThan(analysisQuality(good as never).score);
  });

  it("forces a second run and keeps it when it is better", async () => {
    mocks.analysisFor.mockResolvedValueOnce(worse).mockResolvedValueOnce(good).mockResolvedValue(good);
    const [row] = await seedRepos(["a/b"], 1, () => {}, 2);
    expect(mocks.enqueue).toHaveBeenCalledWith(REPO_JOB_KIND, expect.objectContaining({ force: true }), expect.anything());
    expect(mocks.saveAnalysis).toHaveBeenCalledWith("sample", repo.latestSha, expect.objectContaining({ graph: good.graph, readStats: expect.objectContaining({ seedRuns: 2 }) }));
    expect(row).toMatchObject({ status: "cached", runs: 2, kept: "latest" });
  });

  it("restores the earlier analysis when the second run is worse", async () => {
    mocks.analysisFor.mockResolvedValueOnce(good).mockResolvedValueOnce(worse).mockResolvedValue(good);
    const [row] = await seedRepos(["a/b"], 1, () => {}, 2);
    expect(mocks.saveAnalysis).toHaveBeenCalledWith("sample", repo.latestSha, expect.objectContaining({ graph: good.graph }));
    expect(row).toMatchObject({ runs: 2, kept: "earlier" });
  });

  it("resumes without paying again once the runs are done", async () => {
    mocks.analysisFor.mockResolvedValue({ ...good, readStats: { seedRuns: 2 } });
    const [row] = await seedRepos(["a/b"], 1, () => {}, 2);
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.saveAnalysis).not.toHaveBeenCalled();
    expect(row).toMatchObject({ status: "cached", runs: 2 });
  });
});
