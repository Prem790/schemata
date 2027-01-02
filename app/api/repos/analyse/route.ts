import { readJson } from "@/lib/http/json";
import { NextResponse } from "next/server";
import { z } from "zod";
import { captureServer, visitor } from "@/lib/analytics/server";
import { dbEnabled } from "@/lib/db/pool";
import { startRepoAnalysis, startUncountedRepoRun } from "@/lib/db/rateLimit";
import { guestCookieHeader, guestIdentity } from "@/lib/guest/cookie";
import { verifyTurnstile } from "@/lib/guest/turnstile";
import { activeJob, deleteEvent, enqueue } from "@/lib/jobs/queue";
import type { RepoJobPayload } from "@/lib/jobs/repoAnalysis";
import { orUnavailable } from "@/lib/http/unavailable";
import { lookupAllowance } from "@/lib/repo/allowance";
import { checkRepo } from "@/lib/repo/check";
import { parseRepoName } from "@/lib/repo/names";
import { isAdminEmail } from "@/lib/admin";
import { analysisFor } from "@/lib/db/repos";
import { ENGINE_VERSION, REPO_JOB_KIND } from "@/lib/repo/engine";
import { repoJobKey } from "@/lib/repo/state";
import { clientNetwork, currentUser } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  owner: z.string().max(100),
  name: z.string().max(120),
  turnstile_token: z.string().max(4096).optional(),
  /** Admins only: analyse again even though the latest commit already has a current analysis. */
  regenerate: z.boolean().optional(),
});

const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers?: HeadersInit) =>
  NextResponse.json({ error: { code, message, ...extra } }, { status, headers });

/**
 * POST /api/repos/analyse { owner, name, turnstile_token?, regenerate? }: analyse a public repository's latest commit
 * with the current engine. Only ever started by a person clicking "Generate diagram", "Refresh" or "Regenerate"; never
 * automatically.
 * Answers: { status: "ready" } (already analysed by the current engine, nothing counted), { status: "running", jobId }
 * (an analysis of the same commit is under way, nothing counted), or 202 { status: "queued", jobId } (counted, except
 * for admins: their runs only count towards the budget).
 */
export const POST = orUnavailable(async (req: Request) => {
  if (!dbEnabled()) return fail(503, "not_configured", "Repository analysis needs a database on this server.");
  const json = await readJson(req);
  if (json.tooLarge) return fail(413, "body_too_large", "Request body exceeds 8 KB.");
  const parsed = Body.safeParse(json.value);
  const names = parsed.success ? parseRepoName(parsed.data.owner, parsed.data.name) : null;
  if (!parsed.success || !names) return fail(400, "invalid_repository", "That isn't a GitHub repository name.");

  const user = await currentUser(req);
  const userId = user?.id ?? null;
  const admin = isAdminEmail(user?.email);
  const guest = userId ? null : guestIdentity(req);
  const withCookie = (res: NextResponse) => {
    if (guest?.isNew) res.headers.append("Set-Cookie", guestCookieHeader(guest.id));
    return res;
  };

  const check = await checkRepo(names.owner, names.name, { mayAsk: lookupAllowance(req) });
  if (!check.ok) return fail(check.reason === "unavailable" ? 404 : 503, check.reason, check.message);
  const repo = check.repo;
  if (!repo.latestSha) return fail(503, "github_busy", "Couldn't read this repository's latest commit. Try again in a minute.");

  // Already analysed by the current engine (only an admin may run it again), or being analysed: free for everyone.
  const force = admin && parsed.data.regenerate === true;
  if (!force && (await analysisFor(repo.id, repo.latestSha, ENGINE_VERSION))) return NextResponse.json({ status: "ready" });
  const key = repoJobKey(repo.id, repo.latestSha);
  const running = await activeJob(key);
  if (running) return NextResponse.json({ status: "running", jobId: running.id });

  // A fresh analysis costs model time: guests prove they're a person, then everyone's daily allowance is checked.
  const ip = clientNetwork(req);
  const distinctId = userId ?? visitor(req, "guest:" + guest!.id);
  if (admin) {
    const budget = await startUncountedRepoRun(userId, ip);
    if (!budget.ok) {
      captureServer("limit_hit", distinctId, { kind: "repo", limit: budget.code });
      return fail(429, budget.code, budget.message);
    }
    const { eventId } = budget;
    const payload: RepoJobPayload = { repoId: repo.id, sha: repo.latestSha, distinctId, force, engineVersion: ENGINE_VERSION };
    const job = await enqueue(REPO_JOB_KIND, payload, { dedupeKey: key, eventId, maxAttempts: 3 });
    if (job.existing) {
      await deleteEvent(eventId);
      return NextResponse.json({ status: "running", jobId: job.id });
    }
    return NextResponse.json({ status: "queued", jobId: job.id }, { status: 202 });
  }
  if (guest) {
    const bot = await verifyTurnstile(parsed.data.turnstile_token, req);
    if (!bot.ok) return withCookie(fail(403, bot.code, bot.message));
  }
  const limit = await startRepoAnalysis({ userId, guestId: guest?.id ?? null }, ip);
  if (!limit.ok) {
    captureServer("limit_hit", distinctId, { kind: "repo", limit: limit.code });
    return withCookie(
      fail(429, limit.code, limit.message, { retryAfterSec: limit.retryAfterSec, signInHelps: !userId && limit.code !== "repo_global_daily" && limit.code !== "spend_daily" && limit.code !== "ai_off" && limit.code !== "repo_ip_daily" }, { "Retry-After": String(limit.retryAfterSec) }),
    );
  }
  const payload: RepoJobPayload = { repoId: repo.id, sha: repo.latestSha, distinctId, engineVersion: ENGINE_VERSION };
  const job = await enqueue(REPO_JOB_KIND, payload, { dedupeKey: key, eventId: limit.eventId, maxAttempts: 3 });
  if (job.existing) {
    // Someone started the same analysis a moment ago: share it, and give this allowance back.
    await deleteEvent(limit.eventId);
    return withCookie(NextResponse.json({ status: "running", jobId: job.id }));
  }
  captureServer("repo_analysis_started", distinctId, { repo: `${repo.owner}/${repo.name}`, stars: repo.stars, kind: userId ? "user" : "guest" });
  return withCookie(NextResponse.json({ status: "queued", jobId: job.id }, { status: 202 }));
});
