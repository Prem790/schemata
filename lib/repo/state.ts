import { cache } from "react";
import { type RepoAnalysis, type RepoRow, servedAnalysis } from "@/lib/db/repos";
import { type Job, latestJob } from "@/lib/jobs/queue";
import { jobError } from "./jobError";
import { ENGINE_VERSION } from "./engine";

/**
 * Jobs for one repository, commit and engine version share this key, so two people asking at once share one analysis
 * (and a new engine version can run beside a finished analysis by the old one).
 */
export const repoJobKey = (repoId: string, sha: string, engineVersion = ENGINE_VERSION) => `repo:${repoId}@${sha}#v${engineVersion}`;

export type RepoState = {
  /** The analysis to show (see servedAnalysis). */
  analysis: RepoAnalysis | null;
  /** True when the repository has newer commits than the analysis shown. */
  outdated: boolean;
  /** True when the analysis shown was made by an older engine: an improved diagram is available. */
  olderEngine: boolean;
  /** The analysis of the latest commit by the current engine, if one is queued, running, or failed last time. */
  job: Pick<Job, "id" | "status" | "progress" | "error"> | null;
};

export const pageAnalysis = cache(servedAnalysis);

export async function repoState(repo: RepoRow): Promise<RepoState> {
  const [analysis, job] = await Promise.all([
    pageAnalysis(repo.id, repo.latestSha),
    repo.latestSha ? latestJob(repoJobKey(repo.id, repo.latestSha)) : null,
  ]);
  const outdated = !!analysis && !!repo.latestSha && analysis.sha !== repo.latestSha;
  const olderEngine = !!analysis && analysis.engineVersion < ENGINE_VERSION;
  const current = !!analysis && !outdated && !olderEngine;
  // A job is shown even beside a current analysis: an admin's regeneration is running.
  // A failure shows when there's no current analysis, or when it's newer than the one shown (a failed regeneration).
  const showJob =
    job && (job.status === "queued" || job.status === "running" || (job.status === "failed" && (!current || job.createdAt > analysis!.createdAt)));
  return {
    analysis,
    outdated,
    olderEngine,
    job: showJob ? { id: job.id, status: job.status, progress: job.progress, error: job.status === "failed" ? jobError(job.error) : null } : null,
  };
}

/** Repository pages are indexed (and listed in the gallery and sitemap) only once analysed, and only with 10+ stars. */
export const INDEX_MIN_STARS = 10;
export const isIndexable = (repo: RepoRow, analysed: boolean) => analysed && repo.stars >= INDEX_MIN_STARS;
