import { GitHubBusyError, RepoUnavailableError } from "@/lib/github/client";
import { fetchHeadSha, fetchRepoInfo } from "@/lib/github/repo";
import { type RepoRow, findRepo, markRepoUnavailable, reposToRecheck, saveRepo, touchRepo } from "@/lib/db/repos";

/** How often we ask GitHub whether a repository has a newer commit. */
export const CHECK_EVERY_MS = 10 * 60 * 1000;

export type RepoCheck =
  | { ok: true; repo: RepoRow; stale: boolean }
  | { ok: false; reason: "unavailable" | "github_busy"; message: string };

/** Names GitHub doesn't know (or won't show), until when: asking again at once would only use up our allowance. */
const missing = new Map<string, number>();
const key = (owner: string, name: string) => `${owner}/${name}`.toLowerCase();

/**
 * The repository's details and latest commit. Asks GitHub at most once every 10 minutes per repository, with ETags so
 * an unchanged answer is free; in between, and whenever GitHub is busy, the saved details are used (`stale`).
 * `mayAsk` is the visitor's own allowance, used only when GitHub really has to be asked.
 * When GitHub says it is private or gone, its saved map is hidden everywhere until it is public again.
 */
export async function checkRepo(owner: string, name: string, opts: { force?: boolean; mayAsk?: () => boolean } = {}): Promise<RepoCheck> {
  const row = await findRepo(owner, name);
  const recent = row?.lastCheckedAt && Date.now() - new Date(row.lastCheckedAt).getTime() < CHECK_EVERY_MS;
  const gone = { ok: false, reason: "unavailable", message: new RepoUnavailableError().message } as const;
  if (row?.unavailableAt && recent && !opts.force) return gone;
  if (row?.latestSha && recent && !opts.force) return { ok: true, repo: row, stale: false };
  if (!row) {
    const until = missing.get(key(owner, name)) ?? 0;
    if (until > Date.now() && !opts.force) return gone;
  }
  if (opts.mayAsk && !opts.mayAsk()) {
    if (row?.latestSha && !row.unavailableAt) return { ok: true, repo: row, stale: true };
    return { ok: false, reason: "github_busy", message: "You've opened a lot of repositories in the last hour. Repositories already mapped still open; try a new one a little later." };
  }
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
    if (err instanceof RepoUnavailableError) {
      if (row) await markRepoUnavailable(row.id);
      else {
        if (missing.size >= 5000) missing.delete(missing.keys().next().value!);
        missing.set(key(owner, name), Date.now() + CHECK_EVERY_MS);
      }
      return { ok: false, reason: "unavailable", message: err.message };
    }
    if (row?.unavailableAt) return gone; // GitHub is busy, and last time it said private or gone
    if (row?.latestSha) return { ok: true, repo: row, stale: true };
    if (err instanceof GitHubBusyError) return { ok: false, reason: "github_busy", message: err.message };
    throw err;
  }
}

/**
 * Asks GitHub about a few mapped repositories nobody opened for a day, so the gallery, embeds and MCP stop showing one
 * that became private. Run every minute by the worker; stops as soon as GitHub is busy.
 */
export async function recheckRepos(limit = 5): Promise<void> {
  for (const r of await reposToRecheck(limit)) {
    const c = await checkRepo(r.owner, r.name, { force: true });
    if (c.ok ? c.stale : c.reason === "github_busy") return;
  }
}
