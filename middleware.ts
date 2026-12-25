import { NextResponse, type NextRequest } from "next/server";
import { db, dbEnabled } from "@/lib/db/pool";
import { ENGINE_VERSION } from "@/lib/repo/engine";
import { publicRepoRequest } from "@/lib/repo/publicCache";

export const config = {
  runtime: "nodejs",
  matcher: ["/:owner/:repo", "/r/:owner/:repo"],
};

export async function middleware(req: NextRequest) {
  const response = NextResponse.next();
  const names = publicRepoRequest(req);
  if (!names || !dbEnabled()) return response;
  // An indexed existence check avoids fetching a second copy of the graph.
  try {
    const ready = await (
      await db()
    ).query(
      `SELECT 1 FROM repos r JOIN repo_analyses a ON a.repo_id=r.id AND a.sha=r.latest_sha
     WHERE lower(r.owner)=lower($1) AND lower(r.name)=lower($2)
       AND r.owner=$1 AND r.name=$2 AND a.engine_version=$3 AND a.layout IS NOT NULL
       AND r.last_checked_at > now()-interval '9 minutes'
       AND NOT EXISTS(SELECT 1 FROM jobs WHERE dedupe_key='repo:'||r.id||'@'||r.latest_sha||'#v'||a.engine_version
                      AND status IN ('queued','running','failed')) LIMIT 1`,
      [names.owner, names.name, ENGINE_VERSION],
    );
    // Next rewrites Vary on dynamic pages. Let the reverse proxy apply the
    // shared header only after inspecting the final content type and status.
    if (ready.rowCount) response.headers.set("X-Schemata-Public-Map", "1");
  } catch {
    /* An unavailable cache check must leave Next's private default intact. */
  }
  return response;
}
