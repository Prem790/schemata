import type { RepoInfo } from "@/lib/github/repo";
import type { RepoGraph, RepoLayout } from "@/lib/repo/graph";
import { db } from "./pool";

export type RepoRow = {
  id: string;
  owner: string;
  name: string;
  description: string | null;
  stars: number;
  defaultBranch: string | null;
  latestSha: string | null;
  etagRepo: string | null;
  etagCommit: string | null;
  lastCheckedAt: Date | null;
};

export type ReadStats = {
  treeEntries: number;
  treeSkipped: number;
  treeCut: number;
  treeTruncatedByGitHub: boolean;
  keyFiles: number;
  keyFileBytes: number;
};

export type RepoAnalysis = {
  id: string;
  sha: string;
  graph: RepoGraph;
  layout: RepoLayout | null;
  notes: string[];
  readStats: ReadStats | null;
  model: string | null;
  createdAt: Date;
};

const REPO_COLS = `id, owner, name, description, stars, default_branch AS "defaultBranch", latest_sha AS "latestSha",
  etag_repo AS "etagRepo", etag_commit AS "etagCommit", last_checked_at AS "lastCheckedAt"`;
const ANALYSIS_COLS = `id, sha, graph, layout, notes, read_stats AS "readStats", model, created_at AS "createdAt"`;

/** A repository by name, matched the way GitHub does (case-insensitive). */
export async function getRepo(owner: string, name: string): Promise<RepoRow | null> {
  const { rows } = await (await db()).query<RepoRow>(
    `SELECT ${REPO_COLS} FROM repos WHERE lower(owner) = lower($1) AND lower(name) = lower($2)`,
    [owner, name],
  );
  return rows[0] ?? null;
}

export async function getRepoById(id: string): Promise<RepoRow | null> {
  const { rows } = await (await db()).query<RepoRow>(`SELECT ${REPO_COLS} FROM repos WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

/** Saves what GitHub said about a repository (by its current name) and when we last asked. */
export async function saveRepo(info: RepoInfo, latest: { sha: string | null; etagRepo: string | null; etagCommit: string | null }): Promise<RepoRow> {
  const { rows } = await (await db()).query<RepoRow>(
    `INSERT INTO repos (owner, name, description, stars, default_branch, latest_sha, etag_repo, etag_commit, last_checked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (lower(owner), lower(name)) DO UPDATE SET
       owner = EXCLUDED.owner, name = EXCLUDED.name, description = EXCLUDED.description, stars = EXCLUDED.stars,
       default_branch = EXCLUDED.default_branch, latest_sha = coalesce(EXCLUDED.latest_sha, repos.latest_sha),
       etag_repo = EXCLUDED.etag_repo, etag_commit = EXCLUDED.etag_commit, last_checked_at = now(), updated_at = now()
     RETURNING ${REPO_COLS}`,
    [info.owner, info.name, info.description, info.stars, info.defaultBranch, latest.sha, latest.etagRepo, latest.etagCommit],
  );
  return rows[0];
}

/** Notes that we asked GitHub just now (nothing changed). */
export async function touchRepo(id: string): Promise<void> {
  await (await db()).query("UPDATE repos SET last_checked_at = now() WHERE id = $1", [id]);
}

export type GalleryItem = { owner: string; name: string; stars: number; summary: string; analysedAt: Date };

/**
 * Analysed repositories with at least `minStars` stars (the indexable ones), most recently analysed first: for the
 * /repos gallery and the sitemap.
 */
export async function listGallery(limit: number, offset = 0, minStars = 10): Promise<GalleryItem[]> {
  const { rows } = await (await db()).query<GalleryItem>(
    `SELECT r.owner, r.name, r.stars, a.graph->>'summary' AS summary, a.created_at AS "analysedAt"
       FROM repos r
       JOIN LATERAL (SELECT graph, created_at FROM repo_analyses WHERE repo_id = r.id ORDER BY created_at DESC LIMIT 1) a ON true
      WHERE r.stars >= $3
      ORDER BY a.created_at DESC
      LIMIT $1 OFFSET $2`,
    [limit, offset, minStars],
  );
  return rows;
}

/** The most recent analysis of a repository (any commit). */
export async function latestAnalysis(repoId: string): Promise<RepoAnalysis | null> {
  const { rows } = await (await db()).query<RepoAnalysis>(
    `SELECT ${ANALYSIS_COLS} FROM repo_analyses WHERE repo_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [repoId],
  );
  return rows[0] ?? null;
}

export async function analysisAt(repoId: string, sha: string): Promise<RepoAnalysis | null> {
  const { rows } = await (await db()).query<RepoAnalysis>(`SELECT ${ANALYSIS_COLS} FROM repo_analyses WHERE repo_id = $1 AND sha = $2`, [repoId, sha]);
  return rows[0] ?? null;
}

export async function saveAnalysis(
  repoId: string,
  sha: string,
  a: { graph: RepoGraph; layout: RepoLayout | null; notes: string[]; readStats: ReadStats; model: string | null },
): Promise<string> {
  const { rows } = await (await db()).query<{ id: string }>(
    `INSERT INTO repo_analyses (repo_id, sha, graph, layout, notes, read_stats, model) VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (repo_id, sha) DO UPDATE SET graph = EXCLUDED.graph, layout = EXCLUDED.layout, notes = EXCLUDED.notes,
       read_stats = EXCLUDED.read_stats, model = EXCLUDED.model, created_at = now()
     RETURNING id`,
    [repoId, sha, JSON.stringify(a.graph), a.layout ? JSON.stringify(a.layout) : null, JSON.stringify(a.notes), JSON.stringify(a.readStats), a.model],
  );
  return rows[0].id;
}
