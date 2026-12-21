import { type LlmCall, summarize } from "@/lib/usage/cost";
import { db } from "./pool";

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
      [eventId, run.status, Math.round(run.totalMs), total.llmCalls, total.tokensIn, total.tokensOut, total.costUsd],
    );
  } catch (err) {
    console.error("[usage] could not close event:", (err as Error).message);
    // At least mark it finished, so it stops counting as "in progress".
    await pool.query("UPDATE generation_events SET finished_at = now() WHERE id = $1", [eventId]).catch(() => {});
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
    console.error("[usage] could not save model calls:", (err as Error).message);
  }
}
