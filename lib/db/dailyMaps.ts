import { db } from "./pool";

type Outcome = "started" | "up_to_date" | "failed";

/** Notes that a repository's turn is over for today. */
export async function claimDailyMap(day: string, repo: string, outcome: Outcome, more: { jobId?: string; note?: string } = {}): Promise<void> {
  await (await db()).query(
    "INSERT INTO daily_maps (day, repo, outcome, job_id, note) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (day, repo) DO NOTHING",
    [day, repo, outcome, more.jobId ?? null, more.note?.slice(0, 200) ?? null],
  );
}

/** Is one of today's maps still being made? */
export async function dailyBusy(day: string): Promise<boolean> {
  const { rowCount } = await (await db()).query(
    "SELECT 1 FROM daily_maps d JOIN jobs j ON j.id = d.job_id WHERE d.day = $1 AND j.status IN ('queued', 'running') LIMIT 1",
    [day],
  );
  return !!rowCount;
}

/**
 * The repositories that haven't had their turn today. Those without a map come first, in the list's order; then the
 * oldest map, so when the money runs out it isn't always the same ones that wait.
 */
export async function nextDailyRepos(day: string, repos: string[]): Promise<string[]> {
  const { rows } = await (await db()).query<{ repo: string }>(
    `SELECT l.repo FROM unnest($2::text[]) WITH ORDINALITY l(repo, n)
       LEFT JOIN repos r ON lower(r.owner || '/' || r.name) = lower(l.repo)
       LEFT JOIN LATERAL (SELECT max(created_at) AS at FROM repo_analyses WHERE repo_id = r.id AND NOT is_mock) a ON true
      WHERE NOT EXISTS (SELECT 1 FROM daily_maps d WHERE d.day = $1 AND d.repo = l.repo)
      ORDER BY a.at ASC NULLS FIRST, l.n`,
    [day, repos],
  );
  return rows.map((r) => r.repo);
}

/** What the morning run spent in the last 20 hours. A run without a known price counts as `estimate`. */
export async function dailySpend(mark: string, estimate: number): Promise<number> {
  const { rows } = await (await db()).query<{ usd: number }>(
    `SELECT coalesce(sum(CASE WHEN cost_usd IS NULL AND (finished_at IS NULL OR llm_calls > 0) THEN $2::float ELSE coalesce(cost_usd, 0)::float END), 0)::float AS usd
       FROM generation_events WHERE ip = $1 AND started_at > now() - interval '20 hours'`,
    [mark, estimate],
  );
  return rows[0].usd;
}

export type DailyMapRow = { repo: string; outcome: Outcome | "made"; note: string | null; at: Date };

/** The latest morning run, for the admin page. */
export async function latestDailyMaps(): Promise<DailyMapRow[]> {
  const { rows } = await (await db()).query<DailyMapRow>(
    `SELECT d.repo, d.at, coalesce(d.note, CASE WHEN j.status = 'failed' THEN left(j.error, 200) END) AS note,
            CASE WHEN d.outcome <> 'started' THEN d.outcome WHEN j.status = 'done' THEN 'made' WHEN j.status = 'failed' THEN 'failed' ELSE 'started' END AS outcome
       FROM daily_maps d LEFT JOIN jobs j ON j.id = d.job_id
      WHERE d.day = (SELECT max(day) FROM daily_maps) ORDER BY d.at DESC`,
  );
  return rows;
}
