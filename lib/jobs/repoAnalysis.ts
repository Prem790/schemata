import { captureServer } from "@/lib/analytics/server";
import { config } from "@/lib/config";
import { analysisAt, getRepoById, saveAnalysis } from "@/lib/db/repos";
import { recordRun } from "@/lib/db/usageLog";
import { RepoUnavailableError } from "@/lib/github/client";
import { getProvider } from "@/lib/llm/provider";
import { analyseRepo } from "@/lib/repo/analyse";
import { recordCalls } from "@/lib/usage/cost";
import { type JobHandler, PermanentJobError } from "./worker";

export type RepoJobPayload = {
  repoId: string;
  sha: string;
  /** For product analytics: an account id or "guest:<id>", never an email. */
  distinctId: string;
};

/**
 * Analyses one repository at one commit and saves the result. Every model call is recorded and priced against the
 * run's limit record (purpose "repo_analysis"), so its cost shows on the admin page, retries included.
 */
export const repoAnalysisHandler: JobHandler = async (job, ctx) => {
  const p = job.payload as RepoJobPayload;
  const repo = await getRepoById(p.repoId);
  if (!repo) throw new PermanentJobError("The repository is no longer known.");
  const done = await analysisAt(repo.id, p.sha);
  if (done) return { analysisId: done.id };

  const usage = recordCalls(await getProvider(), config.llmPrices);
  const started = Date.now();
  try {
    const result = await analyseRepo({ owner: repo.owner, name: repo.name, description: repo.description, sha: p.sha }, usage.llm, ctx.progress);
    const analysisId = await saveAnalysis(repo.id, p.sha, result);
    if (job.eventId) await recordRun(job.eventId, { status: "completed", totalMs: Date.now() - started, calls: usage.calls }, { accumulate: true });
    captureServer("repo_analysis_completed", p.distinctId, {
      repo: `${repo.owner}/${repo.name}`,
      stars: repo.stars,
      parts: result.graph.parts.length,
      partial: result.notes.length > 0,
      seconds: Math.round((Date.now() - started) / 100) / 10,
    });
    return { analysisId };
  } catch (err) {
    // The calls made so far still cost money: record them even when the attempt fails.
    if (job.eventId) await recordRun(job.eventId, { status: "failed", totalMs: Date.now() - started, calls: usage.calls }, { accumulate: true });
    if (err instanceof RepoUnavailableError) throw new PermanentJobError(err.message);
    throw err;
  }
};
