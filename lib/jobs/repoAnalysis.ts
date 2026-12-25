import { TarballTooBigError } from "@/lib/github/tarball";
import { captureServer } from "@/lib/analytics/server";
import { config } from "@/lib/config";
import { analysisFor, getRepoById, saveAnalysis, verifyAnalysisStorage } from "@/lib/db/repos";
import { recordRun } from "@/lib/db/usageLog";
import { GitHubBusyError, RepoUnavailableError } from "@/lib/github/client";
import { getRepoProvider } from "@/lib/llm/provider";
import { RepoCheckError, analyseRepo } from "@/lib/repo/analyse";
import { ENGINE_VERSION } from "@/lib/repo/engine";
import { recordCalls, summarize } from "@/lib/usage/cost";
import { type JobHandler, PermanentJobError, RetryableJobError } from "./worker";

export type RepoJobPayload = {
  repoId: string;
  sha: string;
  /** For product analytics: an account id or "guest:<id>", never an email. */
  distinctId: string;
  /** Run even if this commit already has an analysis by the current engine (an admin's Regenerate). */
  force?: boolean;
  /** Gallery seeds stop at the archive limit instead of using the tree fallback. */
  skipOversized?: boolean;
  /** The engine the job was queued for. A worker on an older engine leaves it for an up-to-date worker. */
  engineVersion?: number;
};

/**
 * Analyses one repository at one commit and saves the result. Every model call is recorded and priced against the
 * run's limit record (purposes "repo_understand" and "repo_map"), so its cost shows on the admin page, retries included.
 */
export const repoAnalysisHandler: JobHandler = async (job, ctx) => {
  const p = job.payload as RepoJobPayload;
  if (p.engineVersion && p.engineVersion > ENGINE_VERSION) {
    throw new RetryableJobError(`This worker runs engine v${ENGINE_VERSION}, the job needs v${p.engineVersion}: restart the worker with the new code.`);
  }
  const repo = await getRepoById(p.repoId);
  if (!repo) throw new PermanentJobError("The repository is no longer known.");
  if (!p.force) {
    const done = await analysisFor(repo.id, p.sha, ENGINE_VERSION);
    if (done) return { analysisId: done.id };
  }

  const worker = `v${ENGINE_VERSION}/pid-${process.pid}`;
  console.info("[repo] start", { worker, job: job.id, attempt: job.attempts });
  await verifyAnalysisStorage();
  const llm = await getRepoProvider();
  const usage = recordCalls(llm, config.llmPrices);
  const started = Date.now();
  try {
    const result = await analyseRepo({ owner: repo.owner, name: repo.name, description: repo.description, sha: p.sha, skipOversized: p.skipOversized }, usage.llm, ctx.progress);
    const totalMs = Date.now() - started;
    result.readStats.worker = worker;
    const timings = result.readStats.timings ??= {};
    timings.queue = Math.max(0, started - job.createdAt.getTime());
    const saving = Date.now();
    const analysisId = await saveAnalysis(repo.id, p.sha, {
      ...result,
      engineVersion: ENGINE_VERSION,
      isMock: llm.name === "mock",
      totalMs,
      costUsd: summarize(usage.calls).costUsd,
    });
    console.info("[repo] complete", { worker, job: job.id, timings: { ...timings, save: Date.now() - saving }, calls: usage.calls.length });
    if (job.eventId) await recordRun(job.eventId, { status: "completed", totalMs, calls: usage.calls }, { accumulate: true });
    captureServer("repo_analysis_completed", p.distinctId, {
      repo: `${repo.owner}/${repo.name}`,
      stars: repo.stars,
      parts: result.graph.parts.length,
      partial: result.notes.length > 0,
      mode: result.readStats.mode,
      codeArrows: result.readStats.codeArrows,
      inferredArrows: result.readStats.inferredArrows,
      seconds: Math.round(totalMs / 100) / 10,
      engine: ENGINE_VERSION,
    });
    return { analysisId };
  } catch (err) {
    if (p.skipOversized && err instanceof TarballTooBigError) {
      if (job.eventId) await recordRun(job.eventId, {status: "completed", totalMs: Date.now() - started, calls: []});
      return { skipped: "too_big", reason: err.message };
    }
    console.error("[repo] failed", { worker, job: job.id, elapsed: Date.now() - started, calls: usage.calls.length });
    // The calls made so far still cost money: record them even when the attempt fails.
    if (job.eventId) await recordRun(job.eventId, { status: "failed", totalMs: Date.now() - started, calls: usage.calls }, { accumulate: true });
    if (err instanceof RepoUnavailableError || err instanceof RepoCheckError) throw new PermanentJobError(err.message);
    if (err instanceof GitHubBusyError) throw new RetryableJobError(err.message);
    throw err;
  }
};
