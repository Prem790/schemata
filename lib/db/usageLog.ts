import { AI_OFF_MESSAGE, type LlmCall, summarize } from "@/lib/usage/cost";
import { db } from "./pool";

import { captureMessage } from "@sentry/node";
import type { Pool, PoolClient } from "pg";
import { config } from "@/lib/config";

type Kind = keyof typeof config.spendEstimates;
type Spend = Record<Kind | "total", number>;
type Connection = Pool | PoolClient;

/** A map still has money to spend while its job waits or runs, however long the queue, and again between two tries. */
const LIVE_JOB = "id IN (SELECT event_id FROM jobs WHERE status IN ('queued','running') AND event_id IS NOT NULL)";

// One snapshot for all kinds. A failed run can still have billable calls.
async function snapshot(client: Connection) {
  const estimates = config.spendEstimates;
  const { rows } = await client.query<{
    kind: Kind;
    paid: string;
    active: number;
    median: number | null;
    unpriced: number;
  }>(`
    SELECT kind,
      coalesce(sum(cost_usd) FILTER (WHERE finished_at > now()-interval '24 hours'),0) AS paid,
      count(*) FILTER (WHERE finished_at IS NULL OR ${LIVE_JOB})::int AS active,
      count(*) FILTER (WHERE finished_at > now()-interval '24 hours' AND cost_usd IS NULL AND llm_calls > 0)::int AS unpriced,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY cost_usd)
        FILTER (WHERE finished_at IS NOT NULL AND cost_usd > 0) AS median
    FROM generation_events
    WHERE finished_at > now()-interval '7 days'
       OR (finished_at IS NULL AND started_at > now()-interval '30 minutes')
       OR ${LIVE_JOB}
    GROUP BY kind`);
  const spend: Spend = { total: 0, design: 0, repo: 0, repo_chat: 0 };
  for (const { kind, paid, active, unpriced, median } of rows) {
    estimates[kind] = median ?? estimates[kind];
    spend[kind] = Number(paid) + (active + unpriced) * estimates[kind];
    spend.total += spend[kind];
  }
  return { spend, estimates };
}

/** Use the same positive 7-day median and cold-start estimate as reservations. */
export async function estimatedRepoCost() {
  return (await snapshot(await db())).estimates.repo;
}

export async function spendLast24h(kind?: Kind): Promise<number> {
  return (await snapshot(await db())).spend[kind ?? "total"];
}

export const budgetDenied = {
  ok: false,
  code: "spend_daily",
  message: "Schemata has reached its daily budget. Try again tomorrow.",
  retryAfterSec: 86400,
} as const;

export const aiPaused = { ok: false, code: "ai_off", message: AI_OFF_MESSAGE, retryAfterSec: 3600 } as const;

/** One reservation at a time, app-wide, until the transaction ends: every count and cap below sees the one before it. */
export const lockReservations = (client: PoolClient) => client.query("SELECT pg_advisory_xact_lock(4900016)");

// All entry points take this lock after their fairness checks. Use a separate
// statement so READ COMMITTED sees the preceding reservation after waiting.
export async function checkBudget(client: PoolClient, kind: Kind) {
  if (config.aiOff) return aiPaused;
  const caps = config.spendCaps;
  if (!caps.total && !caps[kind]) return null;
  await lockReservations(client);
  const { spend, estimates } = await snapshot(client);
  for (const key of ["total", kind] as const) {
    if (
      caps[key] &&
      Math.round((spend[key] + estimates[kind]) * 1e9) >
        Math.round(caps[key] * 1e9)
    )
      return budgetDenied;
  }
  return null;
}

// Run outside the reservation transaction. Alert delivery must never undo a run.
export async function warnOnSpend(client: Connection) {
  try {
    const caps = config.spendCaps;
    if (!Object.values(caps).some(Boolean)) return;
    const { spend } = await snapshot(client);
    const crossed = (Object.keys(caps) as (keyof Spend)[]).filter(
      (key) => caps[key] > 0 && spend[key] >= 0.8 * caps[key],
    );
    if (!crossed.length) return;
    const claim = await client.query(
      "INSERT INTO spend_alerts(utc_day) VALUES ((now() AT TIME ZONE 'UTC')::date) ON CONFLICT DO NOTHING RETURNING utc_day",
    );
    if (claim.rowCount)
      captureMessage("Schemata reached 80% of its rolling daily budget", {
        level: "warning",
        extra: { crossed, spend, caps },
      });
  } catch (error) {
    console.error("[usage] budget warning unavailable", error);
  }
}

export type RunStatus = "completed" | "partial" | "failed";

/**
 * Closes a generation's rate-limit event with how it ended, how long it took and what it cost, and stores one row
 * per model call in llm_calls. The event is closed first and on its own, so the usage limits keep working even if
 * the call rows can't be written. Best effort: errors are logged, never thrown.
 */
export async function recordRun(
  eventId: string,
  run: { status: RunStatus; totalMs: number; calls: LlmCall[] },
  /** For jobs that may be retried: the run's totals add up every attempt's calls, not just this one's. */
  opts: { accumulate?: boolean } = {},
): Promise<void> {
  const pool = await db();
  const total = summarize(run.calls);
  try {
    await pool.query(
      `UPDATE generation_events
          SET finished_at = now(), status = $2, total_ms = $3, llm_calls = $4, tokens_in = $5, tokens_out = $6, cost_usd = $7
        WHERE id = $1`,
      [
        eventId,
        run.status,
        Math.round(run.totalMs),
        total.llmCalls,
        total.tokensIn,
        total.tokensOut,
        total.costUsd,
      ],
    );
  } catch (err) {
    console.error("[usage] could not close event:", (err as Error).message);
    // At least mark it finished, so it stops counting as "in progress".
    await pool
      .query("UPDATE generation_events SET finished_at = now() WHERE id = $1", [
        eventId,
      ])
      .catch(() => {});
    return;
  }
  if (!run.calls.length) return;
  try {
    const c = run.calls;
    await pool.query(
      `INSERT INTO llm_calls (event_id, purpose, diagram_type, model, tokens_in, tokens_out, ms, ok, cost_usd)
       SELECT $1, * FROM unnest($2::text[], $3::text[], $4::text[], $5::int[], $6::int[], $7::int[], $8::boolean[], $9::numeric[])`,
      [
        eventId,
        c.map((x) => x.purpose),
        c.map((x) => x.diagramType),
        c.map((x) => x.model),
        c.map((x) => x.tokensIn),
        c.map((x) => x.tokensOut),
        c.map((x) => Math.round(x.ms)),
        c.map((x) => x.ok),
        c.map((x) => x.costUsd),
      ],
    );
    if (opts.accumulate) {
      await pool.query(
        `UPDATE generation_events e
            SET llm_calls = s.n, tokens_in = s.tin, tokens_out = s.tout, cost_usd = s.cost
           FROM (SELECT count(*)::int AS n, coalesce(sum(tokens_in), 0)::int AS tin, coalesce(sum(tokens_out), 0)::int AS tout,
                        CASE WHEN bool_or(cost_usd IS NULL AND tokens_in + tokens_out > 0) THEN NULL ELSE coalesce(sum(cost_usd), 0) END AS cost
                   FROM llm_calls WHERE event_id = $1) s
          WHERE e.id = $1`,
        [eventId],
      );
    }
  } catch (err) {
    console.error(
      "[usage] could not save model calls:",
      (err as Error).message,
    );
  }
  await warnOnSpend(pool);
}
