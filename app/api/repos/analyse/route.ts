import { NextResponse } from "next/server";
import { z } from "zod";
import { captureServer } from "@/lib/analytics/server";
import { dbEnabled } from "@/lib/db/pool";
import { startRepoAnalysis } from "@/lib/db/rateLimit";
import { guestCookieHeader, guestIdentity } from "@/lib/guest/cookie";
import { verifyTurnstile } from "@/lib/guest/turnstile";
import { activeJob, deleteEvent, enqueue } from "@/lib/jobs/queue";
import type { RepoJobPayload } from "@/lib/jobs/repoAnalysis";
import { checkRepo } from "@/lib/repo/check";
import { parseRepoName } from "@/lib/repo/names";
import { repoJobKey } from "@/lib/repo/state";
import { analysisAt } from "@/lib/db/repos";
import { clientIp, currentUserId } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ owner: z.string().max(100), name: z.string().max(120), turnstile_token: z.string().max(4096).optional() });

const fail = (status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers?: HeadersInit) =>
  NextResponse.json({ error: { code, message, ...extra } }, { status, headers });

/**
 * POST /api/repos/analyse { owner, name, turnstile_token? }: start analysing a public repository's latest commit.
 * Only ever started by a person clicking "Generate diagram" (or "Refresh"); never automatically.
 * Answers: { status: "ready" } (already analysed, nothing counted), { status: "running", jobId } (someone else's
 * analysis of the same commit is under way, nothing counted), or 202 { status: "queued", jobId } (counted).
 */
export async function POST(req: Request) {
  if (!dbEnabled()) return fail(503, "not_configured", "Repository analysis needs a database on this server.");
  const parsed = Body.safeParse(await req.json().catch(() => null));
  const names = parsed.success ? parseRepoName(parsed.data.owner, parsed.data.name) : null;
  if (!parsed.success || !names) return fail(400, "invalid_repository", "That isn't a GitHub repository name.");

  const userId = await currentUserId(req);
  const guest = userId ? null : guestIdentity(req);
  const withCookie = (res: NextResponse) => {
    if (guest?.isNew) res.headers.append("Set-Cookie", guestCookieHeader(guest.id));
    return res;
  };

  const check = await checkRepo(names.owner, names.name);
  if (!check.ok) return fail(check.reason === "unavailable" ? 404 : 503, check.reason, check.message);
  const repo = check.repo;
  if (!repo.latestSha) return fail(503, "github_busy", "Couldn't read this repository's latest commit. Try again in a minute.");

  // Already analysed, or being analysed: free for everyone.
  if (await analysisAt(repo.id, repo.latestSha)) return NextResponse.json({ status: "ready" });
  const key = repoJobKey(repo.id, repo.latestSha);
  const running = await activeJob(key);
  if (running) return NextResponse.json({ status: "running", jobId: running.id });

  // A fresh analysis costs model time: guests prove they're a person, then everyone's daily allowance is checked.
  const ip = clientIp(req);
  if (guest) {
    const bot = await verifyTurnstile(parsed.data.turnstile_token, ip);
    if (!bot.ok) return withCookie(fail(403, bot.code, bot.message));
  }
  const limit = await startRepoAnalysis({ userId, guestId: guest?.id ?? null }, ip);
  if (!limit.ok) {
    return withCookie(
      fail(429, limit.code, limit.message, { retryAfterSec: limit.retryAfterSec, signInHelps: !userId && limit.code !== "repo_global_daily" }, { "Retry-After": String(limit.retryAfterSec) }),
    );
  }
  const distinctId = userId ?? `guest:${guest!.id}`;
  const payload: RepoJobPayload = { repoId: repo.id, sha: repo.latestSha, distinctId };
  const job = await enqueue("repo_analysis", payload, { dedupeKey: key, eventId: limit.eventId, maxAttempts: 3 });
  if (job.existing) {
    // Someone started the same analysis a moment ago: share it, and give this allowance back.
    await deleteEvent(limit.eventId);
    return withCookie(NextResponse.json({ status: "running", jobId: job.id }));
  }
  captureServer("repo_analysis_started", distinctId, { repo: `${repo.owner}/${repo.name}`, stars: repo.stars, kind: userId ? "user" : "guest" });
  return withCookie(NextResponse.json({ status: "queued", jobId: job.id }, { status: 202 }));
}
