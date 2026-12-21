import { GitHubBusyError, RepoUnavailableError } from "@/lib/github/client";
import { fetchHeadSha, fetchRepoInfo } from "@/lib/github/repo";
import { type RepoRow, getRepo, saveRepo, touchRepo } from "@/lib/db/repos";

/** How often we ask GitHub whether a repository has a newer commit. */
export const CHECK_EVERY_MS = 10 * 60 * 1000;

export type RepoCheck =
  | { ok: true; repo: RepoRow; stale: boolean }
  | { ok: false; reason: "unavailable" | "github_busy"; message: string };

/**
 * The repository's details and latest commit. Asks GitHub at most once every 10 minutes per repository, with ETags so
 * an unchanged answer is free; in between, and whenever GitHub is busy, the saved details are used (`stale`).
 */
export async function checkRepo(owner: string, name: string, opts: { force?: boolean } = {}): Promise<RepoCheck> {
  const row = await getRepo(owner, name);
  const recent = row?.lastCheckedAt && Date.now() - new Date(row.lastCheckedAt).getTime() < CHECK_EVERY_MS;
  if (row?.latestSha && recent && !opts.force) return { ok: true, repo: row, stale: false };
  try {
    const r = await fetchRepoInfo(row?.owner ?? owner, row?.name ?? name, row?.etagRepo);
    const info = r.info ?? (row && row.defaultBranch ? { owner: row.owner, name: row.name, description: row.description, stars: row.stars, defaultBranch: row.defaultBranch, private: false } : null);
    if (!info) throw new Error("GitHub said unchanged for a repository we don't have");
    const sameBranch = row?.defaultBranch === info.defaultBranch;
    const h = await fetchHeadSha(info.owner, info.name, info.defaultBranch, sameBranch ? row?.etagCommit : null);
    if (row && !r.info && !h.sha) {
      await touchRepo(row.id);
      return { ok: true, repo: { ...row, lastCheckedAt: new Date() }, stale: false };
    }
    const saved = await saveRepo(info, { sha: h.sha ?? row?.latestSha ?? null, etagRepo: r.etag, etagCommit: h.etag });
    return { ok: true, repo: saved, stale: false };
  } catch (err) {
    if (err instanceof RepoUnavailableError) return { ok: false, reason: "unavailable", message: err.message };
    if (row?.latestSha) return { ok: true, repo: row, stale: true };
    if (err instanceof GitHubBusyError) return { ok: false, reason: "github_busy", message: err.message };
    throw err;
  }
}
