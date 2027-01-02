import { config } from "@/lib/config";
import { ADMIN_TIME_ZONE } from "@/lib/db/admin";
import { claimDailyMap, dailyBusy, dailySpend, nextDailyRepos } from "@/lib/db/dailyMaps";
import { startUncountedRepoRun } from "@/lib/db/rateLimit";
import { analysisFor } from "@/lib/db/repos";
import { estimatedRepoCost } from "@/lib/db/usageLog";
import { deleteEvent, enqueue, failedRuns } from "@/lib/jobs/queue";
import type { RepoJobPayload } from "@/lib/jobs/repoAnalysis";
import { checkRepo } from "./check";
import { ENGINE_VERSION, REPO_JOB_KIND } from "./engine";
import { repoJobKey } from "./state";

/**
 * The repositories we keep mapped ourselves: the gallery's, and every example on the homepage. The homepage's come
 * first, so they are ready first when the gallery is still empty.
 */
export const DAILY_REPOS = [
  "psf/requests", "expressjs/express", "BurntSushi/ripgrep", "gin-gonic/gin", "fastapi/fastapi",
  "pallets/flask", "django/django", "encode/httpx", "pydantic/pydantic", "pallets/click", "Textualize/rich", "redis/redis-py",
  "fastify/fastify", "honojs/hono", "koajs/koa", "nestjs/nest", "axios/axios", "colinhacks/zod", "immerjs/immer",
  "labstack/echo", "gofiber/fiber", "go-chi/chi", "spf13/cobra",
  "tokio-rs/axum", "actix/actix-web", "sharkdp/bat",
  "spring-projects/spring-petclinic", "sinatra/sinatra", "laravel/framework", "ktorio/ktor",
];

/** The morning run starts at this hour in ADMIN_TIME_ZONE (India by default). */
export const DAILY_HOUR = 8;
/** Marks the morning run's own cost among all runs (generation_events.ip). */
export const DAILY_MARK = "daily-maps";
/** A commit that failed this often isn't tried again; the next commit is. */
const MAX_FAILURES = 3;

/** Today's date and the hour, in the site's time zone. */
export function localTime(now: Date): { day: string; hour: number } {
  const part = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: ADMIN_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return { day: `${part.year}-${part.month}-${part.day}`, hour: Number(part.hour) };
}

/**
 * One step of the morning run; the worker calls it every minute. From 8 am it goes through DAILY_REPOS once a day:
 * a repository with new commits gets a new map, the others are only noted and cost nothing. It starts one map at a
 * time, so a visitor's map never waits behind a row of ours. What is done is kept in the database, so a restart goes on
 * where it stopped, and a server that was off at 8 catches up. Returns what it did, for the log and the tests.
 */
export async function dailyMaps(now = new Date()): Promise<"off" | "early" | "busy" | "done" | "started" | "budget" | "github_busy"> {
  const cap = config.dailyMapsUsd;
  if (cap <= 0 || config.aiOff) return "off";
  const { day, hour } = localTime(now);
  if (hour < DAILY_HOUR) return "early";
  if (await dailyBusy(day)) return "busy";

  let skipped = false;
  for (const slug of await nextDailyRepos(day, DAILY_REPOS)) {
    const [owner, name] = slug.split("/");
    const check = await checkRepo(owner, name, { force: true }).catch((err) => {
      console.error(`[daily] ${slug}:`, (err as Error)?.message ?? err);
      return null;
    });
    if (!check) {
      skipped = true; // tried again in a minute, and never in the way of the others
      continue;
    }
    if (!check.ok && check.reason === "github_busy") return "github_busy";
    if (!check.ok) {
      await claimDailyMap(day, slug, "failed", { note: check.message });
      continue;
    }
    if (check.stale) return "github_busy";
    const { repo } = check;
    if (!repo.latestSha) {
      await claimDailyMap(day, slug, "failed", { note: "No commits." });
      continue;
    }
    if (await analysisFor(repo.id, repo.latestSha, ENGINE_VERSION)) {
      await claimDailyMap(day, slug, "up_to_date");
      continue;
    }
    const key = repoJobKey(repo.id, repo.latestSha);
    if ((await failedRuns(key)) >= MAX_FAILURES) {
      await claimDailyMap(day, slug, "failed", { note: "This commit failed before. Waiting for the next one." });
      continue;
    }

    const cost = await estimatedRepoCost();
    if ((await dailySpend(DAILY_MARK, cost)) + cost > cap + 1e-9) return "budget";
    const run = await startUncountedRepoRun(null, DAILY_MARK);
    if (!run.ok) return "budget"; // the site's own daily limit: visitors used it, so this waits
    const payload: RepoJobPayload = { repoId: repo.id, sha: repo.latestSha, distinctId: "daily", engineVersion: ENGINE_VERSION };
    const job = await enqueue(REPO_JOB_KIND, payload, { dedupeKey: key, eventId: run.eventId, maxAttempts: 2 }).catch(async (err) => {
      await deleteEvent(run.eventId);
      throw err;
    });
    if (job.existing) await deleteEvent(run.eventId); // a visitor asked for the same map a moment ago
    await claimDailyMap(day, slug, "started", { jobId: job.id });
    return "started";
  }
  return skipped ? "github_busy" : "done";
}
