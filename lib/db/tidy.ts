import { db } from "./pool";

/** What the privacy page promises. Change both together. */
export const KEEP_ADDRESS_DAYS = 30;
export const KEEP_ACTIONS_DAYS = 90;
/** A design still "running" after this long was cut off by a restart. */
const CUT_OFF_MINUTES = 20;

/** Housekeeping, run by the worker every 10 minutes: old network addresses, used-up codes and sign-ins, cut-off designs. */
export async function tidy(): Promise<void> {
  const pool = await db();
  await pool.query(
    `UPDATE versions SET status = 'failed', error = 'This design was interrupted. Send it again.'
      WHERE status = 'running' AND created_at < now() - make_interval(mins => $1)`,
    [CUT_OFF_MINUTES],
  );
  // Counted in the limits as before, but no longer open. Maps are closed by their job (lib/jobs/queue.ts).
  await pool.query(
    `UPDATE generation_events SET finished_at = started_at, status = 'failed'
      WHERE finished_at IS NULL AND kind <> 'repo' AND started_at < now() - interval '30 minutes'`,
  );
  await pool.query("UPDATE generation_events SET ip = NULL WHERE ip IS NOT NULL AND started_at < now() - make_interval(days => $1)", [KEEP_ADDRESS_DAYS]);
  await pool.query("DELETE FROM audit_log WHERE at < now() - make_interval(days => $1)", [KEEP_ACTIONS_DAYS]);
  await pool.query("DELETE FROM auth_verifications WHERE expires_at < now() - interval '1 hour'");
  await pool.query("DELETE FROM daily_maps WHERE day < current_date - 30");
  await pool.query("DELETE FROM auth_sessions WHERE expires_at < now()");
}
