import { db } from "@/lib/db/pool";
import { startUncountedRepoRun } from "@/lib/db/rateLimit";
import { analysisFor, type ReadStats, type RepoAnalysis, saveAnalysis } from "@/lib/db/repos";
import { activeJob, deleteEvent, enqueue, getJob } from "@/lib/jobs/queue";
import type { RepoJobPayload } from "@/lib/jobs/repoAnalysis";
import { checkRepo } from "./check";
import { ENGINE_VERSION, REPO_JOB_KIND } from "./engine";
import { layoutQuality } from "./layout";
import { auditRuntime } from "./runtime";
import { parseRepoInput } from "./names";
import { repoJobKey } from "./state";

export function parseSeedList(text: string) {
  const names = new Map<string, string>();
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const value = line.split("#")[0].trim();
    if (!value) continue;
    const parsed = parseRepoInput(value);
    if (!parsed) throw new Error(`Invalid repository on line ${i + 1}`);
    const slug = parsed.owner + "/" + parsed.name;
    if (!names.has(slug.toLowerCase())) names.set(slug.toLowerCase(), slug);
  }
  return [...names.values()];
}
export type SeedRow = {
  repo: string;
  status:
    | "planned"
    | "cached"
    | "shared"
    | "seeded"
    | "skipped"
    | "failed"
    | "budget"
    | "pending";
  seconds: number;
  usd: number | null;
  parts: number | null;
  crossings: number | null;
  reason: string | null;
  sha?: string;
  jobId?: string;
  mock?: boolean;
  /** Analyses made for this commit and engine so far (best of N), and which one was kept after the last run. */
  runs?: number;
  kept?: "earlier" | "latest";
};
const row = (repo: string): SeedRow => ({
  repo,
  status: "planned",
  seconds: 0,
  usd: 0,
  parts: null,
  crossings: null,
  reason: null,
});
export function seedPlan(repos: string[], median: number) {
  return {
    estimatedUsd: Number((repos.length * median).toFixed(6)),
    rows: repos.map((repo) => ({ ...row(repo), usd: median })),
  };
}
/**
 * A deterministic quality score for a saved analysis (lower is better), so two runs of the same commit can be
 * compared without a model: arrows through boxes, visible crossings, boxes no actor reaches, a missing main flow of
 * 3+ steps, and (lightly) crossings that only appear on hover. A little credit for depth, capped so size alone
 * never wins.
 */
export function analysisQuality(a: Pick<RepoAnalysis, "graph" | "layout" | "insights">) {
  const visible = a.layout ? layoutQuality(a.graph, a.layout) : null;
  const all = a.layout ? layoutQuality(a.graph, a.layout, true) : null;
  const unreachable = auditRuntime(a.graph, []).unreachableParts;
  const flowSteps = Math.max(0, ...(a.insights?.flows ?? []).map((f) => new Set(f.steps.map((st) => st.part)).size));
  const codeParts = a.graph.parts.filter((p) => p.kind === "code").length;
  if (!visible || !all) return { score: Number.POSITIVE_INFINITY, crossings: null, unreachable, flowSteps, codeParts };
  const score =
    100 * visible.throughBoxes +
    3 * visible.crossings +
    5 * unreachable +
    (flowSteps >= 3 ? 0 : 6) +
    0.5 * (all.crossings - visible.crossings) -
    0.5 * Math.min(codeParts, 16);
  return { score: Number(score.toFixed(2)), crossings: visible.crossings, unreachable, flowSteps, codeParts };
}
function metrics(a: RepoAnalysis) {
  return {
    parts: a.graph.parts.length,
    crossings: a.layout ? layoutQuality(a.graph, a.layout).crossings : null,
    mock: a.isMock,
  };
}
const seedRuns = (a: RepoAnalysis) => (a.readStats as { seedRuns?: number } | null)?.seedRuns ?? 1;

/** Reserve an admin run, enqueue one analysis job (forced when re-running a cached commit) and wait for it. */
async function runJob(
  out: SeedRow,
  repo: { id: string },
  sha: string,
  stopped: () => boolean,
  force: boolean,
): Promise<"done" | "skipped" | "budget" | "pending"> {
  const dedupeKey = repoJobKey(repo.id, sha);
  const active = await activeJob(dedupeKey);
  let owned = false;
  let jobId: string;
  if (active) jobId = active.id;
  else {
    if (stopped()) {
      out.reason = "Stopped before reservation";
      return "budget";
    }
    const budget = await startUncountedRepoRun(null, "seed");
    if (!budget.ok) {
      out.reason = budget.message;
      return "budget";
    }
    const payload: RepoJobPayload = {
      repoId: repo.id,
      sha,
      engineVersion: ENGINE_VERSION,
      distinctId: "cli",
      skipOversized: true,
      ...(force ? { force: true } : {}),
    };
    const job = await enqueue(REPO_JOB_KIND, payload, {
      dedupeKey,
      eventId: budget.eventId,
      maxAttempts: 1,
    }).catch(async (err) => {
      await deleteEvent(budget.eventId);
      throw err;
    });
    if (job.existing) await deleteEvent(budget.eventId);
    owned = !job.existing;
    jobId = job.id;
  }
  out.jobId = jobId;
  const deadline = Date.now() + 10 * 60_000;
  while (true) {
    const job = await getJob(jobId);
    if (!job) throw Error("Queue job disappeared.");
    if (job.status === "failed" || job.status === "done") {
      if (owned && job.eventId) {
        const { rows } = await (
          await db()
        ).query(
          "SELECT cost_usd::float AS cost FROM generation_events WHERE id=$1",
          [job.eventId],
        );
        const cost = rows[0]?.cost ?? null;
        out.usd = out.usd === null || cost === null ? null : Number(((out.usd ?? 0) + cost).toFixed(6));
      }
      if (job.status === "failed") throw Error(job.error || "Analysis failed.");
      const result = job.result as { skipped?: string; reason?: string } | null;
      if (result?.skipped === "too_big") {
        out.reason = result.reason ?? "Archive too large";
        return "skipped";
      }
      if (!owned) out.status = "shared";
      return "done";
    }
    if (Date.now() >= deadline) {
      out.usd = null;
      out.reason = "Job still pending after 10 minutes. Check the worker and rerun.";
      return "pending";
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}

async function processRepo(out: SeedRow, stopped: () => boolean, bestOf = 1) {
  const [owner, name] = out.repo.split("/");
  const checked = await checkRepo(owner, name, { force: true });
  if (!checked.ok) throw Error(checked.message);
  const { repo, stale } = checked;
  const sha = repo.latestSha;
  if (!sha || stale)
    throw Error("Could not verify the current head with GitHub.");
  out.sha = sha;
  let first = await analysisFor(repo.id, sha, ENGINE_VERSION);
  if (first) out.status = "cached";
  else {
    const r = await runJob(out, repo, sha, stopped, false);
    if (r !== "done") {
      out.status = r;
      return;
    }
    first = await analysisFor(repo.id, sha, ENGINE_VERSION);
    if (!first)
      throw Error("Worker completed without a visible analysis. Check the worker provider and engine.");
    if (out.status !== "shared") out.status = "seeded";
  }
  let current: RepoAnalysis = first;
  Object.assign(out, metrics(current));
  out.runs = seedRuns(current);
  // Best of N: runs of the same commit vary, and the gallery is what visitors see first. Each extra run is forced,
  // compared by analysisQuality, and the better analysis is kept. The count is stored, so a rerun resumes.
  for (let n = seedRuns(current) + 1; n <= bestOf && !current.isMock; n++) {
    const before: RepoAnalysis = current;
    const r = await runJob(out, repo, sha, stopped, true);
    if (r !== "done") {
      out.reason = `Extra run ${n} ${r}${out.reason ? ": " + out.reason : ""}`;
      if (r === "budget" || r === "pending") out.status = r;
      return;
    }
    const after = await analysisFor(repo.id, sha, ENGINE_VERSION);
    if (!after) throw Error("Extra run completed without a visible analysis.");
    const keepBefore: boolean = analysisQuality(before).score < analysisQuality(after).score;
    const kept: RepoAnalysis = keepBefore ? before : after;
    await saveAnalysis(repo.id, sha, {
      graph: kept.graph,
      layout: kept.layout,
      notes: kept.notes,
      readStats: { ...(kept.readStats ?? {}), seedRuns: n } as ReadStats,
      model: kept.model,
      facts: kept.facts,
      insights: kept.insights,
      engineVersion: kept.engineVersion,
      isMock: kept.isMock,
      totalMs: kept.totalMs,
      costUsd: kept.costUsd,
    });
    current = (await analysisFor(repo.id, sha, ENGINE_VERSION)) ?? kept;
    out.runs = n;
    out.kept = keepBefore ? "earlier" : "latest";
    Object.assign(out, metrics(current));
  }
}
export async function seedRepos(
  repos: string[],
  concurrency = 2,
  checkpoint: (rows: SeedRow[]) => void = () => {},
  bestOf = 1,
) {
  if (!Number.isSafeInteger(bestOf) || bestOf < 1 || bestOf > 3)
    throw Error("Best of must be between 1 and 3.");
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 8)
    throw Error("Concurrency must be between 1 and 8.");
  const rows: SeedRow[] = [];
  let stopped = false;
  const queue = repos.values();
  async function worker() {
    while (!stopped) {
      const next = queue.next();
      if (next.done) return;
      const out = row(next.value);
      const start = Date.now();
      try {
        await processRepo(out, () => stopped, bestOf);
      } catch (error) {
        out.status = "failed";
        out.reason = error instanceof Error ? error.message : "Unknown failure";
      }
      if (out.status === "budget" || out.status === "pending") stopped = true;
      out.seconds = Number(((Date.now() - start) / 1000).toFixed(2));
      rows.push(out);
      checkpoint(rows);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return rows;
}
