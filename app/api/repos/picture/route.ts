import { dbEnabled } from "@/lib/db/pool";
import { getRepo, servedAnalysis } from "@/lib/db/repos";
import { orUnavailable } from "@/lib/http/unavailable";
import { repoSvg } from "@/lib/repo/export";
import { parseRepoName } from "@/lib/repo/names";

/**
 * A saved map as a picture, for the gallery's cards. Reads what is stored and nothing else. The address names the
 * commit, so a browser may keep it; the short life is for maps drawn again at the same commit by a newer engine.
 */
export const GET = orUnavailable(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const names = parseRepoName(q.get("owner") ?? "", q.get("name") ?? "");
  const sha = q.get("sha") ?? "";
  const missing = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!dbEnabled() || !names || !/^[0-9a-f]{7,40}$/i.test(sha)) return missing();
  const repo = await getRepo(names.owner, names.name);
  const analysis = repo && (await servedAnalysis(repo.id, sha));
  if (!analysis?.layout || analysis.sha !== sha) return missing();
  return new Response(repoSvg(analysis.graph, analysis.layout, "", { theme: q.get("theme") === "dark" ? "dark" : "light" }), {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      // The file is only ever shown as a picture. If it is opened by itself, it can run and load nothing.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
