import { config } from "@/lib/config";
import { db } from "./pool";

/**
 * Rate limits for generations, stored in Postgres so they hold across restarts and server instances.
 * Windows are rolling ("in the last 24 hours"). A limit of 0 means unlimited.
 */

export type LimitResult =
  | { ok: true; eventId: string }
  | { ok: false; code: "busy" | "user_burst" | "user_daily" | "ip_daily" | "global_daily"; message: string; retryAfterSec: number };

function humanWait(sec: number): string {
  if (sec < 90) return `${Math.max(1, Math.round(sec))} seconds`;
  if (sec < 90 * 60) return `${Math.round(sec / 60)} minutes`;
  return `${Math.round(sec / 3600)} hours`;
}

/**
 * Checks every limit and, if allowed, records the start of a generation, as one atomic step per user/IP so two
 * requests arriving together can't both slip through. Requests made with the owner's API token skip the per-user
 * and per-IP limits but still count towards the app-wide daily cap.
 */
export async function startGeneration(userId: string | null, ip: string, viaApiKey: boolean): Promise<LimitResult> {
  const limits = config.rateLimits;
  const client = await (await db()).connect();
  try {
    await client.query("BEGIN");
    // Serialise checks for the same user (and IP), so "one at a time" and the counts are exact.
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [userId ?? `ip:${ip}`]);

    const count = async (where: string, params: unknown[], windowSql: string) => {
      const { rows } = await client.query<{ n: number; oldest: Date | null }>(
        `SELECT count(*)::int AS n, min(started_at) AS oldest FROM generation_events
          WHERE ${where} AND started_at > now() - interval '${windowSql}'`,
        params,
      );
      return rows[0];
    };
    const deny = (code: Exclude<LimitResult, { ok: true }>["code"], message: string, oldest: Date | null, windowSec: number) => {
      const retryAfterSec = oldest ? Math.max(1, Math.ceil((oldest.getTime() + windowSec * 1000 - Date.now()) / 1000)) : windowSec;
      return { ok: false as const, code, message: `${message} Try again in about ${humanWait(retryAfterSec)}.`, retryAfterSec };
    };

    if (userId && !viaApiKey) {
      // A few generations at once per user, e.g. in two tabs (rows older than 10 minutes are treated as stuck).
      if (limits.userConcurrent > 0) {
        const running = await count("user_id = $1 AND finished_at IS NULL", [userId], "10 minutes");
        if (running.n >= limits.userConcurrent) {
          await client.query("ROLLBACK");
          const message =
            limits.userConcurrent === 1
              ? "You already have a design in progress. Wait for it to finish, then send the next one."
              : `You have ${running.n} designs in progress. Wait for one to finish, then send the next one.`;
          return { ok: false, code: "busy", message, retryAfterSec: 30 };
        }
      }
      if (limits.userPer10Min > 0) {
        const r = await count("user_id = $1", [userId], "10 minutes");
        if (r.n >= limits.userPer10Min) {
          await client.query("ROLLBACK");
          return deny("user_burst", `You've sent ${limits.userPer10Min} designs in the last 10 minutes.`, r.oldest, 600);
        }
      }
      if (limits.userPerDay > 0) {
        const r = await count("user_id = $1", [userId], "24 hours");
        if (r.n >= limits.userPerDay) {
          await client.query("ROLLBACK");
          return deny("user_daily", `You've reached today's limit of ${limits.userPerDay} designs.`, r.oldest, 86400);
        }
      }
    }
    if (!viaApiKey && limits.ipPerDay > 0) {
      const r = await count("ip = $1 AND NOT via_api_key", [ip], "24 hours");
      if (r.n >= limits.ipPerDay) {
        await client.query("ROLLBACK");
        return deny("ip_daily", `This network has reached today's limit of ${limits.ipPerDay} designs.`, r.oldest, 86400);
      }
    }
    if (limits.globalPerDay > 0) {
      const r = await count("true", [], "24 hours");
      if (r.n >= limits.globalPerDay) {
        await client.query("ROLLBACK");
        return deny("global_daily", "Schemata has reached its daily limit for everyone.", r.oldest, 86400);
      }
    }

    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO generation_events (user_id, ip, via_api_key) VALUES ($1, $2, $3) RETURNING id",
      [userId, ip, viaApiKey],
    );
    await client.query("COMMIT");
    return { ok: true, eventId: rows[0].id };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function finishGeneration(eventId: string): Promise<void> {
  await (await db()).query("UPDATE generation_events SET finished_at = now() WHERE id = $1", [eventId]);
}
