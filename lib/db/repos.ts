import type { RepoInfo } from "@/lib/github/repo";
import type { RepoInsights } from "@/lib/repo/analyse";
import type { RepoFacts } from "@/lib/repo/facts";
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
  /** When GitHub first said it is private or gone; null while it is public. */
  unavailableAt: Date | null;
};

/** Plan the actual conflict target without executing a write. */
export async function verifyAnalysisStorage() {
  await (await db()).query("EXPLAIN INSERT INTO repo_analyses (repo_id, sha, engine_version) VALUES (NULL, NULL, NULL) ON CONFLICT (repo_id, sha, engine_version) DO NOTHING");
}

export type ReadStats = {
  timings?: Record<string, number>;
  repairs?: number;
  unreachableParts?: number;
  unreachable?: string[];
  primarySteps?: number;
  worker?: string;
  treeEntries: number;
  treeSkipped: number;
  treeCut: number;
  treeTruncatedByGitHub: boolean;
  /** Files whose text was read, and how much. */
  keyFiles: number;
  keyFileBytes: number;
  /** Engine v2: how the code was read, the import graph, and how the arrows were made. */
  mode?: "tarball" | "tree";
  importEdges?: number;
  parsedFiles?: number;
  codeArrows?: number;
  inferredArrows?: number;
  addedArrows?: number;
  droppedArrows?: number;
  droppedParts?: number;
  /** Engine v5: code signals found, and outside services backed by a call site. */
  signals?: number;
  provenExternals?: number;
  /** Seeding: analyses made for this commit and engine (the best one is kept). */
  seedRuns?: number;
};

export type RepoAnalysis = {
  id: string;
  sha: string;
  graph: RepoGraph;
  layout: RepoLayout | null;
  notes: string[];
  readStats: ReadStats | null;
  model: string | null;
  /** Engine v2 and later: facts read by code, and the model's checked notes for the Overview, Structure and Flows. */
  facts: RepoFacts | null;
  insights: RepoInsights | null;
  /** The analysis engine that made it (lib/repo/engine.ts); a newer engine offers "Regenerate". */
  engineVersion: number;
  /** Made by the mock model (development and tests): never served in production, never over a real analysis. */
  isMock: boolean;
  totalMs: number | null;
  costUsd: number | null;
  createdAt: Date;
};

const REPO_COLS = `id, owner, name, description, stars, default_branch AS "defaultBranch", latest_sha AS "latestSha",
  etag_repo AS "etagRepo", etag_commit AS "etagCommit", last_checked_at AS "lastCheckedAt", unavailable_at AS "unavailableAt"`;
const ANALYSIS_COLS = `id, sha, graph, layout, notes, read_stats AS "readStats", model, facts, insights, engine_version AS "engineVersion",
  is_mock AS "isMock", total_ms AS "totalMs", cost_usd::float AS "costUsd", created_at AS "createdAt"`;

/** In production, mock-model analyses are never shown. */
const showMock = () => process.env.NODE_ENV !== "production";

/** A repository whose map may be shown. Null when we don't have it, or GitHub said it is private or gone. */
export async function getRepo(owner: string, name: string): Promise<RepoRow | null> {
  const repo = await findRepo(owner, name);
  return repo && !repo.unavailableAt ? repo : null;
}

/** A repository by name, matched the way GitHub does (case-insensitive), even when it is private or gone now. */
export async function findRepo(owner: string, name: string): Promise<RepoRow | null> {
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
       etag_repo = EXCLUDED.etag_repo, etag_commit = EXCLUDED.etag_commit, last_checked_at = now(), unavailable_at = NULL, updated_at = now()
     RETURNING ${REPO_COLS}`,
    [info.owner, info.name, info.description, info.stars, info.defaultBranch, latest.sha, latest.etagRepo, latest.etagCommit],
  );
  return rows[0];
}

/** Notes that we asked GitHub just now (still public, nothing changed). */
export async function touchRepo(id: string): Promise<void> {
  await (await db()).query("UPDATE repos SET last_checked_at = now(), unavailable_at = NULL WHERE id = $1", [id]);
}

/** GitHub says it is private or gone: hide its map everywhere until GitHub says otherwise. */
export async function markRepoUnavailable(id: string): Promise<void> {
  await (await db()).query("UPDATE repos SET last_checked_at = now(), unavailable_at = coalesce(unavailable_at, now()) WHERE id = $1", [id]);
}

/** Shown repositories GitHub wasn't asked about for a day, in any order (so one that keeps failing can't hold up the rest). */
export async function reposToRecheck(limit: number): Promise<{ owner: string; name: string }[]> {
  const { rows } = await (await db()).query<{ owner: string; name: string }>(
    `SELECT owner, name FROM repos r
      WHERE unavailable_at IS NULL AND (last_checked_at IS NULL OR last_checked_at < now() - interval '1 day')
        AND EXISTS (SELECT 1 FROM repo_analyses a WHERE a.repo_id = r.id)
      ORDER BY random() LIMIT $1`,
    [limit],
  );
  return rows;
}

/** `sha` and `drawn` (whether it has a layout) are for the map's picture, see app/api/repos/picture. */
export type GalleryItem = { owner: string; name: string; stars: number; summary: string; analysedAt: Date; language: string | null; sha: string; drawn: boolean };

// Keep gallery cards and filters on the same saved analysis as the public page.
const galleryRows = `
  FROM repos r
  JOIN LATERAL (
    SELECT graph->>'summary' AS summary, created_at, facts->'languages'->0->>'name' AS language,
      sha, layout IS NOT NULL AS drawn
    FROM repo_analyses WHERE repo_id = r.id AND ($1 OR NOT is_mock)
    ORDER BY is_mock, (sha = coalesce(r.latest_sha,'')) DESC, engine_version DESC, created_at DESC LIMIT 1
  ) a ON true
  WHERE r.stars >= $2 AND r.unavailable_at IS NULL`;

export async function galleryLanguages(minStars = 10): Promise<string[]> {
  const {rows} = await (await db()).query<{language: string}>(
    `SELECT DISTINCT a.language ${galleryRows} AND a.language IS NOT NULL ORDER BY a.language`, [showMock(), minStars]);
  return rows.map(r => r.language);
}

export async function countGallery(minStars = 10, language?: string): Promise<number> {
  const { rows } = await (await db()).query<{ n: number }>(`SELECT count(*)::int AS n ${galleryRows} AND ($3::text IS NULL OR a.language = $3)`, [showMock(), minStars, language?.replaceAll("\0", "") || null]);
  return rows[0].n;
}

export async function listGallery(limit: number, offset = 0, minStars = 10, language?: string): Promise<GalleryItem[]> {
  const { rows } = await (await db()).query<GalleryItem>(
    `SELECT r.owner, r.name, r.stars, a.summary, a.language, a.sha, a.drawn, a.created_at AS "analysedAt"
       ${galleryRows} AND ($3::text IS NULL OR a.language = $3)
      ORDER BY r.stars DESC, a.created_at DESC, r.owner, r.name
      LIMIT $4 OFFSET $5`,
    [showMock(), minStars, language?.replaceAll("\0", "") || null, limit, offset],
  );
  return rows;
}

export type MyRepo = { owner: string; name: string; lastUsedAt: Date };

/**
 * The repositories this person mapped or asked about, most recent first. Read from what is already recorded: the runs
 * counted for them (and the job each one started), and their saved questions. Only repositories with a map to open.
 */
export async function listUserRepos(userId: string, limit = 20): Promise<MyRepo[]> {
  const { rows } = await (await db()).query<MyRepo>(
    `WITH used AS (
       SELECT j.payload->>'repoId' AS repo_id, e.started_at AS at
         FROM generation_events e JOIN jobs j ON j.event_id = e.id
        WHERE e.user_id = $1 AND e.kind = 'repo'
       UNION ALL
       SELECT repo_id::text, created_at FROM repo_answers WHERE user_id = $1
     )
     SELECT r.owner, r.name, max(u.at) AS "lastUsedAt"
       FROM used u JOIN repos r ON r.id::text = u.repo_id
      WHERE r.unavailable_at IS NULL AND EXISTS (SELECT 1 FROM repo_analyses a WHERE a.repo_id = r.id AND ($2 OR NOT a.is_mock))
      GROUP BY r.id
      ORDER BY 3 DESC, r.owner, r.name
      LIMIT $3`,
    [userId, showMock(), limit],
  );
  return rows;
}

/**
 * The analysis to show for a repository: a real analysis always wins over a mock one; then the latest commit; then the
 * newest engine version; then the newest. (Mock analyses are left out entirely in production.)
 */
export async function servedAnalysis(repoId: string, latestSha: string | null): Promise<RepoAnalysis | null> {
  const { rows } = await (await db()).query<RepoAnalysis>(
    `SELECT ${ANALYSIS_COLS} FROM repo_analyses
      WHERE repo_id = $1 AND ($3 OR NOT is_mock)
      ORDER BY is_mock, (sha = $2) DESC, engine_version DESC, created_at DESC
      LIMIT 1`,
    [repoId, latestSha ?? "", showMock()],
  );
  return rows[0] ?? null;
}

/** The analysis of one commit by one engine version, if it exists (and may be shown here). */
export async function analysisFor(repoId: string, sha: string, engineVersion: number): Promise<RepoAnalysis | null> {
  const { rows } = await (await db()).query<RepoAnalysis>(
    `SELECT ${ANALYSIS_COLS} FROM repo_analyses WHERE repo_id = $1 AND sha = $2 AND engine_version = $3 AND ($4 OR NOT is_mock)`,
    [repoId, sha, engineVersion, showMock()],
  );
  return rows[0] ?? null;
}

export type RecentAnalysis = Pick<RepoAnalysis, "id" | "sha" | "model" | "engineVersion" | "isMock" | "totalMs" | "costUsd" | "createdAt"> & {
  owner: string;
  name: string;
  parts: number;
};

/** The latest analyses across all repositories, for the admin page. */
export async function recentAnalyses(limit = 30): Promise<RecentAnalysis[]> {
  const { rows } = await (await db()).query<RecentAnalysis>(
    `SELECT a.id, a.sha, a.model, a.engine_version AS "engineVersion", a.is_mock AS "isMock", a.total_ms AS "totalMs",
            a.cost_usd::float AS "costUsd", a.created_at AS "createdAt", r.owner, r.name,
            jsonb_array_length(a.graph->'parts')::int AS parts
       FROM repo_analyses a JOIN repos r ON r.id = a.repo_id
      ORDER BY a.created_at DESC LIMIT $1`,
    [limit],
  );
  return rows;
}

export async function saveAnalysis(
  repoId: string,
  sha: string,
  a: {
    graph: RepoGraph;
    layout: RepoLayout | null;
    notes: string[];
    readStats: ReadStats;
    model: string | null;
    facts?: RepoFacts | null;
    insights?: RepoInsights | null;
    engineVersion: number;
    isMock: boolean;
    totalMs: number | null;
    costUsd: number | null;
  },
): Promise<string> {
  // Regenerating the same commit with the same engine replaces that analysis; a new engine version adds one.
  const { rows } = await (await db()).query<{ id: string }>(
    `INSERT INTO repo_analyses (repo_id, sha, graph, layout, notes, read_stats, model, engine_version, is_mock, total_ms, cost_usd, facts, insights)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (repo_id, sha, engine_version) DO UPDATE SET graph = EXCLUDED.graph, layout = EXCLUDED.layout,
       notes = EXCLUDED.notes, read_stats = EXCLUDED.read_stats, model = EXCLUDED.model, is_mock = EXCLUDED.is_mock,
       total_ms = EXCLUDED.total_ms, cost_usd = EXCLUDED.cost_usd, facts = EXCLUDED.facts, insights = EXCLUDED.insights, created_at = now()
     RETURNING id`,
    [
      repoId,
      sha,
      JSON.stringify(a.graph),
      a.layout ? JSON.stringify(a.layout) : null,
      JSON.stringify(a.notes),
      JSON.stringify(a.readStats),
      a.model,
      a.engineVersion,
      a.isMock,
      a.totalMs,
      a.costUsd,
      a.facts ? JSON.stringify(a.facts) : null,
      a.insights ? JSON.stringify(a.insights) : null,
    ],
  );
  return rows[0].id;
}

/** Analyses whose layout `npm run repo:relayout` recomputes: one repository's, or every one. */
export async function analysesForRelayout(repo: { owner: string; name: string } | null): Promise<{ id: string; owner: string; name: string; sha: string; engineVersion: number; graph: RepoGraph }[]> {
  const { rows } = await (await db()).query(
    `SELECT a.id, r.owner, r.name, a.sha, a.engine_version AS "engineVersion", a.graph
       FROM repo_analyses a JOIN repos r ON r.id = a.repo_id
      WHERE $1::text IS NULL OR (lower(r.owner) = lower($1) AND lower(r.name) = lower($2))
      ORDER BY a.created_at`,
    [repo?.owner ?? null, repo?.name ?? null],
  );
  return rows;
}

/** Replaces an analysis's stored layout, and its graph when given (the model's other output and the costs are left as they are). */
export async function saveLayout(analysisId: string, layout: RepoLayout, graph?: RepoGraph): Promise<void> {
  await (await db()).query("UPDATE repo_analyses SET layout = $2, graph = COALESCE($3, graph) WHERE id = $1", [analysisId, JSON.stringify(layout), graph ? JSON.stringify(graph) : null]);
}
