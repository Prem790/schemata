// Refreshes the real maps shown on the homepage from the saved analyses, so they always match the engine:
//   npm run showcase
// Writes lib/showcase/requests.json (the map in the hero and the sections under it) and one picture per theme for each
// gallery example in public/showcase. Run it after an engine change, once those repositories are analysed again.
// The homepage's question and answer (lib/showcase/answer.ts) and the two UML drawings are kept by hand.
import { mkdirSync, writeFileSync } from "node:fs";
import { closeDb } from "@/lib/db/pool";
import { getRepo, servedAnalysis } from "@/lib/db/repos";
import { repoSvg } from "@/lib/repo/export";
import { SHOWCASE_MAPS, SHOWCASE_REPO } from "@/lib/showcase/list";

async function analysis(slug: string) {
  const [owner, name] = slug.split("/");
  const repo = await getRepo(owner, name);
  const a = repo && (await servedAnalysis(repo.id, repo.latestSha));
  if (!a?.layout) throw new Error(`${slug} has no saved map. Analyse it first.`);
  return a;
}

async function main() {
  mkdirSync("public/showcase", { recursive: true });
  const a = await analysis(SHOWCASE_REPO);
  const flow = (a.insights?.flows ?? [])[0];
  if (!flow) throw new Error(`${SHOWCASE_REPO} has no flow to show.`);
  writeFileSync("lib/showcase/requests.json", JSON.stringify({ sha: a.sha, graph: a.graph, layout: a.layout, flow }, null, 1) + "\n");
  for (const { slug } of SHOWCASE_MAPS) {
    const m = await analysis(slug);
    for (const theme of ["light", "dark"] as const) writeFileSync(`public/showcase/${slug.split("/")[1]}-${theme}.svg`, repoSvg(m.graph, m.layout!, "", { theme }));
    console.log(`${slug} @ ${m.sha.slice(0, 7)}`);
  }
}

main()
  .catch((err) => {
    console.error((err as Error).message);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
