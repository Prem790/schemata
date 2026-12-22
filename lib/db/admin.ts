import { db } from "./pool";

/** Days on the admin page are calendar days in this time zone. */
export const ADMIN_TIME_ZONE = process.env.ADMIN_TIME_ZONE || "Asia/Kolkata";

export type DayRow = {
  day: string;
  signups: number;
  users: number;
  guests: number;
  designs: number;
  failed: number;
  avgSeconds: number | null;
  costUsd: number;
  /** Fresh repository analyses that finished (or failed). */
  repos: number;
};
export type Totals = { designs: number; failed: number; users: number; guests: number; signups: number; costUsd: number; avgSeconds: number | null; repos: number };
export type AdminStats = {
  timeZone: string;
  totals: { day: Totals; week: Totals; month: Totals };
  days: DayRow[];
  topUsers: { email: string | null; designs: number; costUsd: number }[];
  byPurpose: { purpose: string; calls: number; failed: number; tokensIn: number; tokensOut: number; avgMs: number; costUsd: number }[];
  /** Per model; `repo*` are the calls made for repositories (analysis and chat), to compare REPO_MODEL choices. */
  byModel: { model: string; calls: number; costUsd: number; repoCalls: number; repoCostUsd: number; repoAvgMs: number | null }[];
  /** Model calls in the last 30 days with tokens but no price (set LLM_PRICES). */
  unpricedCalls: number;
  recentFailures: { at: string; kind: "user" | "guest" | "api"; seconds: number | null }[];
  usersTotal: number;
};

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/**
 * Numbers for the admin page: designs (runs that have finished), failures, people, time and model spend, per day for
 * the last `days` days and in total for the last 24 hours, 7 days and 30 days.
 */
export async function adminStats(days = 30): Promise<AdminStats> {
  const pool = await db();
  const tz = ADMIN_TIME_ZONE;

  const totals = async (interval: string): Promise<Totals> => {
    const { rows } = await pool.query(
      `SELECT count(*) FILTER (WHERE status IS NOT NULL AND kind = 'design') AS designs,
              count(*) FILTER (WHERE status IS NOT NULL AND kind = 'repo') AS repos,
              count(*) FILTER (WHERE status = 'failed' AND kind = 'design') AS failed,
              count(DISTINCT user_id) AS users,
              count(DISTINCT guest_id) AS guests,
              coalesce(sum(cost_usd), 0) AS cost,
              avg(total_ms) FILTER (WHERE status IN ('completed', 'partial') AND kind = 'design') / 1000.0 AS avg_s,
              (SELECT count(*) FROM users WHERE created_at > now() - $1::interval) AS signups
         FROM generation_events WHERE started_at > now() - $1::interval`,
      [interval],
    );
    const r = rows[0];
    return { repos: num(r.repos), designs: num(r.designs), failed: num(r.failed), users: num(r.users), guests: num(r.guests), signups: num(r.signups), costUsd: num(r.cost), avgSeconds: numOrNull(r.avg_s) };
  };

  const [day, week, month] = [await totals("24 hours"), await totals("7 days"), await totals("30 days")];

  const daily = await pool.query(
    `WITH d AS (
       SELECT generate_series((now() AT TIME ZONE $1)::date - ($2::int - 1), (now() AT TIME ZONE $1)::date, interval '1 day')::date AS day
     ),
     e AS (SELECT (started_at AT TIME ZONE $1)::date AS day, * FROM generation_events WHERE started_at > now() - ($2::int + 1) * interval '1 day'),
     s AS (SELECT (created_at AT TIME ZONE $1)::date AS day, count(*) AS n FROM users WHERE created_at > now() - ($2::int + 1) * interval '1 day' GROUP BY 1)
     SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
            coalesce(max(s.n), 0) AS signups,
            count(DISTINCT e.user_id) AS users,
            count(DISTINCT e.guest_id) AS guests,
            count(e.id) FILTER (WHERE e.status IS NOT NULL AND e.kind = 'design') AS designs,
            count(e.id) FILTER (WHERE e.status IS NOT NULL AND e.kind = 'repo') AS repos,
            count(e.id) FILTER (WHERE e.status = 'failed' AND e.kind = 'design') AS failed,
            avg(e.total_ms) FILTER (WHERE e.status IN ('completed', 'partial') AND e.kind = 'design') / 1000.0 AS avg_s,
            coalesce(sum(e.cost_usd), 0) AS cost
       FROM d LEFT JOIN e ON e.day = d.day LEFT JOIN s ON s.day = d.day
      GROUP BY d.day ORDER BY d.day DESC`,
    [tz, days],
  );

  const topUsers = await pool.query(
    `SELECT u.email, count(*) FILTER (WHERE e.kind = 'design') AS designs, coalesce(sum(e.cost_usd), 0) AS cost
       FROM generation_events e LEFT JOIN users u ON u.id = e.user_id
      WHERE e.user_id IS NOT NULL AND e.status IS NOT NULL AND e.started_at > now() - interval '30 days'
      GROUP BY u.email ORDER BY cost DESC, designs DESC LIMIT 10`,
  );
  const byPurpose = await pool.query(
    `SELECT purpose, count(*) AS calls, count(*) FILTER (WHERE NOT ok) AS failed, sum(tokens_in) AS tin, sum(tokens_out) AS tout,
            avg(ms) AS avg_ms, coalesce(sum(cost_usd), 0) AS cost
       FROM llm_calls WHERE created_at > now() - interval '30 days' GROUP BY purpose ORDER BY cost DESC, calls DESC`,
  );
  const byModel = await pool.query(
    `SELECT model, count(*) AS calls, coalesce(sum(cost_usd), 0) AS cost,
            count(*) FILTER (WHERE purpose LIKE 'repo%') AS repo_calls,
            coalesce(sum(cost_usd) FILTER (WHERE purpose LIKE 'repo%'), 0) AS repo_cost,
            avg(ms) FILTER (WHERE purpose LIKE 'repo%') AS repo_avg_ms
       FROM llm_calls WHERE created_at > now() - interval '30 days' GROUP BY model ORDER BY cost DESC, calls DESC`,
  );
  const unpriced = await pool.query(
    `SELECT count(*) AS n FROM llm_calls WHERE created_at > now() - interval '30 days' AND cost_usd IS NULL AND tokens_in + tokens_out > 0`,
  );
  const failures = await pool.query(
    `SELECT started_at, user_id IS NOT NULL AS signed_in, guest_id IS NOT NULL AS guest, total_ms
       FROM generation_events WHERE status = 'failed' AND kind = 'design' ORDER BY started_at DESC LIMIT 10`,
  );
  const usersTotal = await pool.query("SELECT count(*) AS n FROM users");

  return {
    timeZone: tz,
    totals: { day, week, month },
    days: daily.rows.map((r) => ({
      day: r.day,
      signups: num(r.signups),
      users: num(r.users),
      guests: num(r.guests),
      designs: num(r.designs),
      repos: num(r.repos),
      failed: num(r.failed),
      avgSeconds: numOrNull(r.avg_s),
      costUsd: num(r.cost),
    })),
    topUsers: topUsers.rows.map((r) => ({ email: r.email, designs: num(r.designs), costUsd: num(r.cost) })),
    byPurpose: byPurpose.rows.map((r) => ({
      purpose: r.purpose,
      calls: num(r.calls),
      failed: num(r.failed),
      tokensIn: num(r.tin),
      tokensOut: num(r.tout),
      avgMs: Math.round(num(r.avg_ms)),
      costUsd: num(r.cost),
    })),
    byModel: byModel.rows.map((r) => ({
      model: r.model,
      calls: num(r.calls),
      costUsd: num(r.cost),
      repoCalls: num(r.repo_calls),
      repoCostUsd: num(r.repo_cost),
      repoAvgMs: numOrNull(r.repo_avg_ms),
    })),
    unpricedCalls: num(unpriced.rows[0].n),
    recentFailures: failures.rows.map((r) => ({
      at: new Date(r.started_at).toISOString(),
      kind: r.signed_in ? "user" : r.guest ? "guest" : "api",
      seconds: r.total_ms === null ? null : Number(r.total_ms) / 1000,
    })),
    usersTotal: num(usersTotal.rows[0].n),
  };
}
