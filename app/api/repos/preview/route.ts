import { getRepo, servedAnalysis } from "@/lib/db/repos";
import { orUnavailable } from "@/lib/http/unavailable";
import { rawFile } from "@/lib/github/repo";
import { parseRepoName } from "@/lib/repo/names";

/** Resolve the file from the stored diagram. The caller never supplies a raw path or URL. */
export const GET = orUnavailable(async (req: Request) => {
  const q = new URL(req.url).searchParams;
  const names = parseRepoName(q.get("owner") ?? "", q.get("name") ?? "");
  const sha = q.get("sha") ?? "";
  const missing = () => Response.json({ text: null }, { status: 404 });
  if (!names || !/^[0-9a-f]{40}$/i.test(sha)) return missing();
  const repo = await getRepo(names.owner, names.name);
  if (!repo) return missing();
  const analysis = await servedAnalysis(repo.id, sha);
  const file = analysis?.graph.parts.find((p) => p.id === q.get("part") && p.kind !== "actor" && p.kind !== "external")?.main;
  if (analysis?.sha !== sha || !file || /[\\\x00-\x1f]/.test(file) ||
    file.split("/").some((s) => !s || s === "." || s === "..")) return missing();
  const text = await rawFile(repo.owner, repo.name, sha, file, 16384);
  if (!text) return missing();
  return Response.json({ text: text.split(/\r?\n/).slice(0,30).join("\n") },
    { headers: { "Cache-Control": "private, max-age=3600" } });
});
