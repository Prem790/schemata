import { NextResponse } from "next/server";
import { dbEnabled } from "@/lib/db/pool";
import { getRepo } from "@/lib/db/repos";
import { parseRepoName } from "@/lib/repo/names";
import { orUnavailable } from "@/lib/http/unavailable";
import { repoState } from "@/lib/repo/state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/repos/status?owner=&name=: where the latest commit's analysis stands, for the page to poll while it runs.
 * { state: "ready" | "queued" | "running" | "failed" | "none", progress, error }. Never calls GitHub.
 */
export const GET = orUnavailable(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const names = parseRepoName(q.get("owner") ?? "", q.get("name") ?? "");
  if (!dbEnabled() || !names) return NextResponse.json({ state: "none" }, { status: names ? 200 : 400 });
  const repo = await getRepo(names.owner, names.name);
  if (!repo) return NextResponse.json({ state: "none" });
  const s = await repoState(repo);
  const ready = !!s.analysis && !s.outdated && !s.olderEngine;
  const busy = s.job?.status === "queued" || s.job?.status === "running";
  return NextResponse.json(
    {
      state: busy ? s.job!.status : ready && s.job?.status !== "failed" ? "ready" : (s.job?.status ?? "none"),
      progress: s.job?.progress ?? null,
      error: s.job?.status === "failed" ? s.job.error : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
});
