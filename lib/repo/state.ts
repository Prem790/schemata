import { type RepoAnalysis, type RepoRow, analysisAt, latestAnalysis } from "@/lib/db/repos";
import { type Job, latestJob } from "@/lib/jobs/queue";

/** Jobs for one repository and commit share this key, so two people asking at once share one analysis. */
export const repoJobKey = (repoId: string, sha: string) => `repo:${repoId}@${sha}`;

export type RepoState = {
  /** The analysis to show: for the latest commit if there is one, else the most recent. */
  analysis: RepoAnalysis | null;
  /** True when the repository has newer commits than the analysis shown. */
  outdated: boolean;
  /** The analysis of the latest commit, if one is queued, running, or failed last time. */
  job: Pick<Job, "id" | "status" | "progress" | "error"> | null;
};

export async function repoState(repo: RepoRow): Promise<RepoState> {
  const atLatest = repo.latestSha ? await analysisAt(repo.id, repo.latestSha) : null;
  const analysis = atLatest ?? (await latestAnalysis(repo.id));
  const job = !atLatest && repo.latestSha ? await latestJob(repoJobKey(repo.id, repo.latestSha)) : null;
  return {
    analysis,
    outdated: !!analysis && !!repo.latestSha && analysis.sha !== repo.latestSha,
    job: job && job.status !== "done" ? { id: job.id, status: job.status, progress: job.progress, error: job.error } : null,
  };
}

/** Repository pages are indexed (and listed in the gallery and sitemap) only once analysed, and only with 10+ stars. */
export const INDEX_MIN_STARS = 10;
export const isIndexable = (repo: RepoRow, analysed: boolean) => analysed && repo.stars >= INDEX_MIN_STARS;
