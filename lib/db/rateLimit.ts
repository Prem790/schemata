import type { PoolClient } from "pg";
import { config } from "@/lib/config";
import { db } from "./pool";

/**
 * Rate limits for generations, stored in Postgres so they hold across restarts and server instances.
 * Windows are rolling ("in the last 24 hours"). A limit of 0 means unlimited.
 */

export type LimitCode = "busy" | "user_burst" | "user_daily" | "ip_daily" | "global_daily" | "guest_daily" | "guest_ip_daily";
export type LimitResult =
  | { ok: true; eventId: string }
  | { ok: false; code: LimitCode; message: string; retryAfterSec: number };
type Denied = Exclude<LimitResult, { ok: true }>;

function humanWait(sec: number): string {
  if (sec < 90) return `${Math.max(1, Math.round(sec))} seconds`;
  if (sec < 90 * 60) return `${Math.round(sec / 60)} minutes`;
  return `${Math.round(sec / 3600)} hours`;
}

/** How many generations match `where` in the window, and when the oldest of them started. */
async function countEvents(client: PoolClient, where: string, params: unknown[], windowSql: string) {
  const { rows } = await client.query<{ n: number; oldest: Date | null }>(
    `SELECT count(*)::int AS n, min(started_at) AS oldest FROM generation_events
      WHERE ${where} AND started_at > now() - interval '${windowSql}'`,
    params,
  );
  return rows[0];
}

/** Seconds until the oldest counted generation leaves the window. */
function secondsUntilFree(oldest: Date | null, windowSec: number): number {
  return oldest ? Math.max(1, Math.ceil((oldest.getTime() + windowSec * 1000 - Date.now()) / 1000)) : windowSec;
}

function deny(code: LimitCode, message: string, oldest: Date | null, windowSec: number): Denied {
  const retryAfterSec = secondsUntilFree(oldest, windowSec);
  return { ok: false, code, message: `${message} Try again in about ${humanWait(retryAfterSec)}.`, retryAfterSec };
}

/**
 * Runs `check` and, if it allows the request, records the start of a generation, inside one transaction holding an
 * advisory lock on `lockKey`, so two requests arriving together can't both slip through.
 */
async function withEvent(
  lockKey: string,
  check: (client: PoolClient) => Promise<Denied | null>,
  row: { userId: string | null; guestId: string | null; ip: string; viaApiKey: boolean },
): Promise<LimitResult> {
  const client = await (await db()).connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [lockKey]);
    const denied = await check(client);
    if (denied) {
      await client.query("ROLLBACK");
      return denied;
    }
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO generation_events (user_id, guest_id, ip, via_api_key) VALUES ($1, $2, $3, $4) RETURNING id",
      [row.userId, row.guestId, row.ip, row.viaApiKey],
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

async function globalCheck(client: PoolClient): Promise<Denied | null> {
  const limit = config.rateLimits.globalPerDay;
  if (limit <= 0) return null;
  const r = await countEvents(client, "true", [], "24 hours");
  return r.n >= limit ? deny("global_daily", "Schemata has reached its daily limit for everyone.", r.oldest, 86400) : null;
}

/**
 * Checks every limit for a signed-in user (or the owner's API token) and, if allowed, records the start of a
 * generation. Requests made with the owner's API token skip the per-user and per-IP limits but still count towards
 * the app-wide daily cap.
 */
export async function startGeneration(userId: string | null, ip: string, viaApiKey: boolean): Promise<LimitResult> {
  const limits = config.rateLimits;
  return withEvent(
    userId ?? `ip:${ip}`,
    async (client) => {
      if (userId && !viaApiKey) {
        // A few generations at once per user, e.g. in two tabs (rows older than 10 minutes are treated as stuck).
        if (limits.userConcurrent > 0) {
          const running = await countEvents(client, "user_id = $1 AND finished_at IS NULL", [userId], "10 minutes");
          if (running.n >= limits.userConcurrent) {
            const message =
              limits.userConcurrent === 1
                ? "You already have a design in progress. Wait for it to finish, then send the next one."
                : `You have ${running.n} designs in progress. Wait for one to finish, then send the next one.`;
            return { ok: false, code: "busy", message, retryAfterSec: 30 };
          }
        }
        if (limits.userPer10Min > 0) {
          const r = await countEvents(client, "user_id = $1", [userId], "10 minutes");
          if (r.n >= limits.userPer10Min) {
            return deny("user_burst", `You've sent ${limits.userPer10Min} designs in the last 10 minutes.`, r.oldest, 600);
          }
        }
        if (limits.userPerDay > 0) {
          const r = await countEvents(client, "user_id = $1", [userId], "24 hours");
          if (r.n >= limits.userPerDay) {
            return deny("user_daily", `You've reached today's limit of ${limits.userPerDay} designs.`, r.oldest, 86400);
          }
        }
      }
      if (!viaApiKey && limits.ipPerDay > 0) {
        const r = await countEvents(client, "ip = $1 AND NOT via_api_key", [ip], "24 hours");
        if (r.n >= limits.ipPerDay) {
          return deny("ip_daily", `This network has reached today's limit of ${limits.ipPerDay} designs.`, r.oldest, 86400);
        }
      }
      return globalCheck(client);
    },
    { userId, guestId: null, ip, viaApiKey },
  );
}

/**
 * Limits for guests (no account): a few designs per browser and per network every 24 hours, follow-ups included,
 * one at a time, plus the app-wide cap. The per-network count is what stops someone clearing cookies to start over.
 */
export async function startGuestGeneration(guestId: string, ip: string): Promise<LimitResult> {
  const limits = config.rateLimits;
  return withEvent(
    `guest-ip:${ip}`,
    async (client) => {
      const running = await countEvents(client, "guest_id = $1 AND finished_at IS NULL", [guestId], "10 minutes");
      if (running.n >= 1) {
        return {
          ok: false,
          code: "busy",
          message: "You already have a design in progress. Wait for it to finish, then send the next one.",
          retryAfterSec: 30,
        };
      }
      if (limits.guestPerDay > 0) {
        const r = await countEvents(client, "guest_id = $1", [guestId], "24 hours");
        if (r.n >= limits.guestPerDay) {
          return deny(
            "guest_daily",
            `You've used your ${limits.guestPerDay} free designs for today. Sign in to keep going, it's free.`,
            r.oldest,
            86400,
          );
        }
      }
      if (limits.guestIpPerDay > 0) {
        const r = await countEvents(client, "guest_id IS NOT NULL AND ip = $1", [ip], "24 hours");
        if (r.n >= limits.guestIpPerDay) {
          return deny("guest_ip_daily", "Free designs on this network are used up for today. Sign in to keep going, it's free.", r.oldest, 86400);
        }
      }
      return globalCheck(client);
    },
    { userId: null, guestId, ip, viaApiKey: false },
  );
}

export type GuestUsage = { limit: number; used: number; remaining: number; resetInSec: number | null };

/** How many free designs a guest has left today (the lower of the per-browser and per-network allowance). */
export async function guestUsage(guestId: string | null, ip: string): Promise<GuestUsage> {
  const { guestPerDay, guestIpPerDay } = config.rateLimits;
  const client = await (await db()).connect();
  try {
    const mine = guestId ? await countEvents(client, "guest_id = $1", [guestId], "24 hours") : { n: 0, oldest: null };
    const network = await countEvents(client, "guest_id IS NOT NULL AND ip = $1", [ip], "24 hours");
    const left = (limit: number, used: number) => (limit > 0 ? Math.max(0, limit - used) : Number.POSITIVE_INFINITY);
    const remaining = Math.min(left(guestPerDay, mine.n), left(guestIpPerDay, network.n), guestPerDay > 0 ? guestPerDay : 99);
    const blocker = left(guestPerDay, mine.n) <= left(guestIpPerDay, network.n) ? mine.oldest : network.oldest;
    return {
      limit: guestPerDay,
      used: mine.n,
      remaining,
      resetInSec: remaining < guestPerDay && blocker ? secondsUntilFree(blocker, 86400) : null,
    };
  } finally {
    client.release();
  }
}

export type UserUsage = { limit: number; used: number; remaining: number };

/** Designs a signed-in user has started in the last 24 hours, against their daily limit (0: no limit). */
export async function userUsage(userId: string): Promise<UserUsage> {
  const limit = config.rateLimits.userPerDay;
  const { rows } = await (await db()).query<{ n: number }>(
    "SELECT count(*)::int AS n FROM generation_events WHERE user_id = $1 AND NOT via_api_key AND started_at > now() - interval '24 hours'",
    [userId],
  );
  const used = rows[0].n;
  return { limit, used, remaining: limit > 0 ? Math.max(0, limit - used) : 0 };
}

export async function finishGeneration(eventId: string): Promise<void> {
  await (await db()).query("UPDATE generation_events SET finished_at = now() WHERE id = $1", [eventId]);
}
