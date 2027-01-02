import { aiPaused, checkBudget, lockReservations, warnOnSpend } from "@/lib/db/usageLog";
import type { PoolClient } from "pg";
import { config } from "@/lib/config";
import { db } from "./pool";

/**
 * Rate limits for generations, stored in Postgres so they hold across restarts and server instances.
 * Windows are rolling ("in the last 24 hours"). A limit of 0 means unlimited.
 */

export type LimitCode =
  | "spend_daily"
  | "ai_off"
  | "busy"
  | "user_burst"
  | "user_daily"
  | "ip_daily"
  | "global_daily"
  | "guest_daily"
  | "guest_ip_daily"
  | "repo_user_daily"
  | "repo_guest_daily"
  | "repo_guest_ip_daily"
  | "repo_ip_daily"
  | "repo_global_daily";

/** What a counted run is: a design (prompt to diagrams) or a repository analysis. Each kind has its own limits. */
export type EventKind = "design" | "repo";
export type LimitResult =
  | { ok: true; eventId: string }
  | { ok: false; code: LimitCode; message: string; retryAfterSec: number };
type Denied = Exclude<LimitResult, { ok: true }>;

function humanWait(sec: number): string {
  if (sec < 90) return `${Math.max(1, Math.round(sec))} seconds`;
  if (sec < 90 * 60) return `${Math.round(sec / 60)} minutes`;
  return `${Math.round(sec / 3600)} hours`;
}

/** How many runs of one kind match `where` in the window, and when the oldest of them started. */
async function countEvents(client: PoolClient, where: string, params: unknown[], windowSql: string, kind: EventKind = "design") {
  const { rows } = await client.query<{ n: number; oldest: Date | null }>(
    `SELECT count(*)::int AS n, min(started_at) AS oldest FROM generation_events
      WHERE ${where} AND kind = '${kind}' AND started_at > now() - interval '${windowSql}'`,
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
  row: { userId: string | null; guestId: string | null; ip: string; viaApiKey: boolean; kind?: EventKind; uncounted?: boolean },
): Promise<LimitResult> {
  const client = await (await db()).connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [lockKey]);
    // The limits for a network and for everyone are shared by many people, so their own lock isn't enough.
    await lockReservations(client);
    const denied = config.aiOff ? aiPaused : ((await check(client)) ?? (await checkBudget(client, row.kind ?? "design")));
    if (denied) {
      await client.query("ROLLBACK");
      return denied;
    }
    const { rows } = await client.query<{ id: string }>(
      "INSERT INTO generation_events (user_id, guest_id, ip, via_api_key, kind, uncounted) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
      [row.userId, row.guestId, row.ip, row.viaApiKey, row.kind ?? "design", row.uncounted ?? false],
    );
    await client.query("COMMIT");
    await warnOnSpend(client);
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

/**
 * Limits for a fresh repository analysis (opening one that's already analysed is free and never comes here):
 * a few a day per signed-in user, one a day per guest (and a few per network, so clearing cookies doesn't help),
 * and an app-wide daily cap that bounds model cost. Records the start of the analysis when allowed.
 */
/** An analysis that failed doesn't use up a person's allowance (it still counts towards the app-wide cap). */
const NOT_FAILED = "status IS DISTINCT FROM 'failed' AND NOT uncounted";

export async function startRepoAnalysis(who: { userId: string | null; guestId: string | null }, ip: string): Promise<LimitResult> {
  const limits = config.rateLimits;
  return withEvent(
    who.userId ? `repo:${who.userId}` : `repo-guest-ip:${ip}`,
    async (client) => {
      if (who.userId && limits.repoUserPerDay > 0) {
        const r = await countEvents(client, `user_id = $1 AND ${NOT_FAILED}`, [who.userId], "24 hours", "repo");
        if (r.n >= limits.repoUserPerDay) {
          return deny("repo_user_daily", `You've analysed ${limits.repoUserPerDay} repositories today, the daily limit.`, r.oldest, 86400);
        }
      }
      if (!who.userId && who.guestId) {
        if (limits.repoGuestPerDay > 0) {
          const r = await countEvents(client, `guest_id = $1 AND ${NOT_FAILED}`, [who.guestId], "24 hours", "repo");
          if (r.n >= limits.repoGuestPerDay) {
            return deny("repo_guest_daily", "You've used today's free repository analysis. Sign in to analyse more, it's free.", r.oldest, 86400);
          }
        }
        if (limits.repoGuestIpPerDay > 0) {
          const r = await countEvents(client, `guest_id IS NOT NULL AND ip = $1 AND ${NOT_FAILED}`, [ip], "24 hours", "repo");
          if (r.n >= limits.repoGuestIpPerDay) {
            return deny("repo_guest_ip_daily", "Free repository analyses on this network are used up for today. Sign in to analyse more, it's free.", r.oldest, 86400);
          }
        }
      }
      if (limits.repoIpPerDay > 0) {
        const r = await countEvents(client, `ip = $1 AND ${NOT_FAILED}`, [ip], "24 hours", "repo");
        if (r.n >= limits.repoIpPerDay) {
          return deny("repo_ip_daily", "New repository analyses on this network are used up for today. Repositories already analysed still open.", r.oldest, 86400);
        }
      }
      if (limits.repoGlobalPerDay > 0) {
        const r = await countEvents(client, "NOT uncounted", [], "24 hours", "repo");
        if (r.n >= limits.repoGlobalPerDay) {
          return deny("repo_global_daily", "Schemata has reached today's limit for new repository analyses. Repositories already analysed still open.", r.oldest, 86400);
        }
      }
      return null;
    },
    { userId: who.userId, guestId: who.userId ? null : who.guestId, ip, viaApiKey: false, kind: "repo" },
  );
}

/**
 * A repository run subject only to the spend cap (an admin's regeneration, or a test run from the command line). It is
 * still recorded, so its time and model cost show on the admin page.
 */
export async function startUncountedRepoRun(userId: string | null, ip: string): Promise<LimitResult> {
  return withEvent(`repo-free:${userId ?? ip}`, async () => null, { userId, guestId: null, ip, viaApiKey: false, kind: "repo", uncounted: true });
}

export type RepoUsage = { limit: number; used: number; remaining: number };

/** Repository analyses a signed-in user has used in the last 24 hours (failed and uncounted runs are free), against
 * their daily limit (0: no limit). Shown under the Generate button. */
export async function repoUsage(userId: string): Promise<RepoUsage> {
  const limit = config.rateLimits.repoUserPerDay;
  const { rows } = await (await db()).query<{ n: number }>(
    `SELECT count(*)::int AS n FROM generation_events
      WHERE user_id = $1 AND kind = 'repo' AND ${NOT_FAILED} AND started_at > now() - interval '24 hours'`,
    [userId],
  );
  const used = rows[0].n;
  return { limit, used, remaining: limit > 0 ? Math.max(0, limit - used) : 0 };
}

export type UserUsage = { limit: number; used: number; remaining: number };

/** Designs a signed-in user has started in the last 24 hours, against their daily limit (0: no limit). */
export async function userUsage(userId: string): Promise<UserUsage> {
  const limit = config.rateLimits.userPerDay;
  const { rows } = await (await db()).query<{ n: number }>(
    "SELECT count(*)::int AS n FROM generation_events WHERE user_id = $1 AND kind = 'design' AND NOT via_api_key AND started_at > now() - interval '24 hours'",
    [userId],
  );
  const used = rows[0].n;
  return { limit, used, remaining: limit > 0 ? Math.max(0, limit - used) : 0 };
}

export async function finishGeneration(eventId: string): Promise<void> {
  await (await db()).query("UPDATE generation_events SET finished_at = now() WHERE id = $1", [eventId]);
}
