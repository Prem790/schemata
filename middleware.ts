import { NextResponse, type NextRequest } from "next/server";
import { db, dbEnabled } from "@/lib/db/pool";
import { ENGINE_VERSION } from "@/lib/repo/engine";
import { clientIp } from "@/lib/http/clientIp";
import { network } from "@/lib/http/network";
import { takeVisit } from "@/lib/http/visits";
import { publicRepoRequest } from "@/lib/repo/publicCache";

export const config = {
  runtime: "nodejs",
  // Everything but the built files, which never change and cost nothing.
  matcher: ["/((?!_next/static/|icons/|favicon.ico).*)"],
};

export async function middleware(req: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    const visit = takeVisit(network(clientIp(req)));
    if (!visit.ok) {
      return new NextResponse("Too many requests. Wait a minute and try again.", {
        status: 429,
        headers: { "Retry-After": String(visit.retryAfter), "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
  }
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
