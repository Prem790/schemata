import "@/components/repo/repo.css";
import { createHash, randomUUID } from "node:crypto";
import { captureServer } from "@/lib/analytics/server";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { RepoDiagram } from "@/components/repo/RepoDiagram";
import { RepoViewer } from "@/components/repo/RepoViewer";
import { RepoStage, StageFrame } from "@/components/repo/stage";
import { getRepo, servedAnalysis } from "@/lib/db/repos";
import { parseRepoName, repoPagePath } from "@/lib/repo/names";
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false } };
export default async function Embed({
  params,
}: {
  params: Promise<{ owner: string; repo: string }>;
}) {
  const { owner, repo } = await params;
  const names = parseRepoName(owner, repo);
  if (!names) notFound();
  const row = await getRepo(names.owner, names.name);
  const a = row && (await servedAnalysis(row.id, row.latestSha));
  if (!row || !a?.layout) notFound();
  const h=await headers();
  if(!h.has("next-router-prefetch") && h.get("purpose")!=="prefetch") captureServer("embed_viewed", "guest:"+randomUUID(), {
    owner_repo:createHash("sha256").update((names.owner+"/"+names.name).toLowerCase()).digest("hex")
  });
  return (
    <main className="repo-embed">
      <RepoStage embedded data={{ graph: a.graph, facts: null, notes: null, sha: a.sha, ...names }}>
        <div className="flex items-center gap-3 px-1">
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight">
            {row.owner}/{row.name}
          </h1>
          <a className="shrink-0 text-sm font-semibold underline decoration-border underline-offset-4 hover:text-link" href={repoPagePath(row.owner, row.name)} target="_blank" rel="noreferrer">
            Open on Schemata
          </a>
        </div>
        <StageFrame>
          <RepoViewer layout={a.layout}>
            <RepoDiagram graph={a.graph} layout={a.layout} />
          </RepoViewer>
        </StageFrame>
      </RepoStage>
    </main>
  );
}
