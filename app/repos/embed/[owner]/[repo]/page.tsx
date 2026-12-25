import { createHash, randomUUID } from "node:crypto";
import { captureServer } from "@/lib/analytics/server";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { RepoDiagram } from "@/components/repo/RepoDiagram";
import { RepoViewer } from "@/components/repo/RepoViewer";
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
  if (!a?.layout) notFound();
  const h=await headers();
  if(!h.has("next-router-prefetch") && h.get("purpose")!=="prefetch") captureServer("embed_viewed", "guest:"+randomUUID(), {
    owner_repo:createHash("sha256").update((names.owner+"/"+names.name).toLowerCase()).digest("hex")
  });
  return (
    <main className="p-2">
      <a
        href={repoPagePath(names.owner, names.name)}
        target="_blank"
        rel="noreferrer"
      >
        View {owner}/{repo} on Schemata ↗
      </a>
      <RepoViewer embedded {...names} sha={a.sha} graph={a.graph} layout={a.layout}>
        <RepoDiagram graph={a.graph} layout={a.layout} />
      </RepoViewer>
    </main>
  );
}
