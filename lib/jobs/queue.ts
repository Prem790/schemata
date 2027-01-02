import { captureServer } from "@/lib/analytics/server";
import type { PoolClient } from "pg";
import { db } from "@/lib/db/pool";

/**
 * A small job queue in Postgres, run by the worker container (scripts/worker.ts). Jobs are claimed with
 * FOR UPDATE SKIP LOCKED, so any number of workers can run side by side without taking the same job. A failed job is
 * retried with a growing wait, up to max_attempts; a job left "running" by a crashed worker goes back in the queue.
 */

export type JobStatus = "queued" | "running" | "done" | "failed";

export type Job<P = unknown> = {
  id: string;
  kind: string;
  payload: P;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  progress: string | null;
  error: string | null;
  result: unknown;
  eventId: string | null;
  createdAt: Date;
  finishedAt: Date | null;
};

const COLUMNS = `id, kind, payload, status, attempts, max_attempts AS "maxAttempts", progress, error, result,
  event_id AS "eventId", created_at AS "createdAt", finished_at AS "finishedAt"`;

/** Seconds to wait before retry number `attempt` (1, 2, ...): 30 s, 60 s, 120 s ... at most 10 minutes. */
export function retryDelaySec(attempt: number): number {
  return Math.min(600, 30 * 2 ** Math.max(0, attempt - 1));
}

/**
 * Adds a job. With a dedupe key, a job with the same key that is still queued or running is returned instead
 * (`existing: true`), so two people asking for the same thing at once share one job.
 */
export async function enqueue<P>(
  kind: string,
  payload: P,
  opts: { dedupeKey?: string; eventId?: string | null; maxAttempts?: number } = {},
): Promise<{ id: string; existing: boolean }> {
  const pool = await db();
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO jobs (kind, payload, dedupe_key, event_id, max_attempts) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (dedupe_key) WHERE status IN ('queued', 'running') DO NOTHING
     RETURNING id`,
    [kind, JSON.stringify(payload), opts.dedupeKey ?? null, opts.eventId ?? null, opts.maxAttempts ?? 3],
  );
  if (rows[0]) return { id: rows[0].id, existing: false };
  const found = await activeJob(opts.dedupeKey!);
  if (found) return { id: found.id, existing: true };
  // The other job finished between the two statements: try once more.
  return enqueue(kind, payload, opts);
}

/** The queued or running job with this dedupe key, if any. */
export async function activeJob(dedupeKey: string): Promise<Job | null> {
  const { rows } = await (await db()).query<Job>(
    `SELECT ${COLUMNS} FROM jobs WHERE dedupe_key = $1 AND status IN ('queued', 'running')`,
    [dedupeKey],
  );
  return rows[0] ?? null;
}

/** The most recent job with this dedupe key, whatever its status (to show progress or why it failed). */
export async function latestJob(dedupeKey: string): Promise<Job | null> {
  const { rows } = await (await db()).query<Job>(
    `SELECT ${COLUMNS} FROM jobs WHERE dedupe_key = $1 ORDER BY created_at DESC LIMIT 1`,
    [dedupeKey],
  );
  return rows[0] ?? null;
}

/** Takes back a run's limit record (used when the run turned out to be shared with someone else's). */
/** How often work with this key has failed for good. */
export async function failedRuns(dedupeKey: string): Promise<number> {
  const { rows } = await (await db()).query<{ n: number }>("SELECT count(*)::int AS n FROM jobs WHERE dedupe_key = $1 AND status = 'failed'", [dedupeKey]);
  return rows[0].n;
}

export async function deleteEvent(eventId: string): Promise<void> {
  await (await db()).query("DELETE FROM generation_events WHERE id = $1", [eventId]);
}

export async function getJob(id: string): Promise<Job | null> {
  const { rows } = await (await db()).query<Job>(`SELECT ${COLUMNS} FROM jobs WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

/** Takes the oldest ready job of the given kinds, marks it running for this worker, and counts the attempt. */
export async function claim(workerId: string, kinds: string[]): Promise<Job | null> {
  const { rows } = await (await db()).query<Job>(
    `UPDATE jobs SET status = 'running', attempts = attempts + 1, locked_at = now(), locked_by = $1, updated_at = now()
      WHERE id = (
        SELECT id FROM jobs
         WHERE status = 'queued' AND run_after <= now() AND kind = ANY($2)
         ORDER BY run_after, created_at
         FOR UPDATE SKIP LOCKED
         LIMIT 1
      )
      RETURNING ${COLUMNS}`,
    [workerId, kinds],
  );
  return rows[0] ?? null;
}

/**
 * With `workerId`, an update only applies while that worker still holds the job. A worker that was presumed dead (its
 * job put back and taken by another worker) then can't overwrite the newer attempt's state.
 */
const OWNED = `status = 'running' AND ($9::text IS NULL OR locked_by = $9)`;

/** The worker is still busy with this job (a slow repository can take longer than requeueStuck waits). */
export async function stillWorking(id: string, workerId: string): Promise<void> {
  await (await db()).query("UPDATE jobs SET locked_at = now() WHERE id = $1 AND status = 'running' AND locked_by = $2", [id, workerId]);
}

/** A short line for the page while the job runs ("Reading files…"). */
export async function setProgress(id: string, progress: string, workerId?: string): Promise<void> {
  await (await db()).query(
    "UPDATE jobs SET progress = $2, updated_at = now() WHERE id = $1 AND status = 'running' AND ($3::text IS NULL OR locked_by = $3)",
    [id, progress.slice(0, 200), workerId ?? null],
  );
}

/** Closes the run's rate-limit event when the job ends for good (keeps a status set by the job itself). */
async function closeEvent(client: PoolClient, jobId: string, status: "completed" | "failed") {
  await client.query(
    `UPDATE generation_events e SET finished_at = coalesce(e.finished_at, now()), status = coalesce(e.status, $2)
       FROM jobs j WHERE j.id = $1 AND e.id = j.event_id`,
    [jobId, status],
  );
}

/** Marks the job done. Returns false (and changes nothing) if `workerId` no longer holds it. */
export async function complete(id: string, result: unknown = null, workerId?: string): Promise<boolean> {
  const client = await (await db()).connect();
  try {
    const { rowCount } = await client.query(
      `UPDATE jobs SET status = 'done', result = $2, progress = NULL, error = NULL, locked_at = NULL, locked_by = NULL,
              finished_at = now(), updated_at = now()
        WHERE id = $1 AND ($3::text IS NULL OR (status = 'running' AND locked_by = $3))`,
      [id, JSON.stringify(result), workerId ?? null],
    );
    if (!rowCount) return false;
    await closeEvent(client, id, "completed");
    return true;
  } finally {
    client.release();
  }
}

type FailedJob = Pick<Job, "kind"|"payload">;
function reportFailure(job:FailedJob, error:string){
  const match = /^repo_analysis_v(\d+)$/.exec(job.kind);
  if(!match)return;
  const id=(job.payload as {distinctId?:unknown}|null)?.distinctId;
  if(typeof id !== "string" || id==="cli")return;
  const reason=/too (big|large)|size limit|exceeds|mb compressed/i.test(error)?"too_big":
    /repository is private|doesn't exist|no longer known|not found|refused access|no commits|repository is empty/i.test(error)?"not_found":
    /lay out|layout|router failed/i.test(error)?"layout":
    /didn't check out|too few connected|validation|check failed|github/i.test(error)?"check_failed":
    /model|gemini|openai|provider|\bAI\b|rate limit|timeout|timed out|429|overloaded/i.test(error)?"provider":"other";
  captureServer("repo_analysis_failed",id,{reason,engine:Number(match[1])});
}

/**
 * Records a failed attempt. The job goes back in the queue after retryDelaySec(attempts), or fails for good after
 * max_attempts (or at once when `final`, for errors a retry can't fix, such as a private repository).
 * Returns whether it will be retried.
 */
export async function fail(id: string, error: string, opts: { final?: boolean; workerId?: string } = {}): Promise<boolean> {
  const client = await (await db()).connect();
  try {
    const { rows } = await client.query<FailedJob & { retry: boolean }>(
      `UPDATE jobs
          SET status = CASE WHEN NOT $3 AND attempts < max_attempts THEN 'queued' ELSE 'failed' END,
              run_after = now() + make_interval(secs => least(600, $4::int * power(2, greatest(attempts - 1, 0))::int)),
              error = $2, progress = NULL, locked_at = NULL, locked_by = NULL, updated_at = now(),
              finished_at = CASE WHEN NOT $3 AND attempts < max_attempts THEN NULL ELSE now() END
        WHERE id = $1 AND ($5::text IS NULL OR (status = 'running' AND locked_by = $5))
        RETURNING kind, payload, status = 'queued' AS retry`,
      [id, error.slice(0, 2000), opts.final ?? false, retryDelaySec(1), opts.workerId ?? null],
    );
    if (!rows[0]) return false; // another worker holds this job now
    const retry = rows[0].retry;
    if (!retry) {
      await closeEvent(client, id, "failed");
      reportFailure(rows[0], error);
    }
    return retry;
  } finally {
    client.release();
  }
}

/**
 * Handles jobs whose worker stopped answering (running longer than `minutes`): back in the queue if attempts are left,
 * otherwise failed for good (so a job that crashes every worker that runs it isn't retried forever). Returns how many
 * were put back. With `heldBy`, also this worker's own jobs, however recent: for a worker that has just started again.
 */
export async function requeueStuck(minutes = 10, heldBy?: string): Promise<number> {
  const client = await (await db()).connect();
  try {
    await client.query("BEGIN");
    const failed = await client.query<FailedJob & { id: string }>(
      `UPDATE jobs SET status = 'failed', error = 'The worker stopped while running this job.', progress = NULL,
              locked_at = NULL, locked_by = NULL, finished_at = now(), updated_at = now()
        WHERE status = 'running' AND (locked_at < now() - make_interval(mins => $1) OR locked_by = $2) AND attempts >= max_attempts
        RETURNING id,kind,payload`,
      [minutes, heldBy ?? null],
    );
    for (const { id } of failed.rows) await closeEvent(client, id, "failed");
    const { rowCount } = await client.query(
      `UPDATE jobs SET status = 'queued', locked_at = NULL, locked_by = NULL, progress = NULL, updated_at = now()
        WHERE status = 'running' AND (locked_at < now() - make_interval(mins => $1) OR locked_by = $2)`,
      [minutes, heldBy ?? null],
    );
    await client.query("COMMIT");
    for (const job of failed.rows) reportFailure(job, "worker stopped");
    return rowCount ?? 0;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** On shutdown: this worker's running jobs go back in the queue at once (the attempt isn't counted). */
export async function requeueMine(workerId: string, ids?: string[]): Promise<number> {
  const { rowCount } = await (await db()).query(
    `UPDATE jobs SET status = 'queued', attempts = greatest(attempts - 1, 0), locked_at = NULL, locked_by = NULL,
            progress = NULL, run_after = now(), updated_at = now()
      WHERE status = 'running' AND locked_by = $1 AND ($2::uuid[] IS NULL OR id = ANY($2))`,
    [workerId, ids ?? null],
  );
  return rowCount ?? 0;
}
