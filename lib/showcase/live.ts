import { db, dbEnabled } from "@/lib/db/pool";
import { getRepo, servedAnalysis } from "@/lib/db/repos";
import { SHOWCASE_MAPS, SHOWCASE_REPO } from "./list";
import { BUILT_IN, type Showcase, makeShowcase } from "./map";

/** The pictures of the homepage's three maps, by repository: the live map's, or the built-in file. */
export type Pictures = Record<string, { light: string; dark: string }>;

const KEEP_MS = 5 * 60_000;
let kept: { at: number; value: { map: Showcase; pictures: Pictures } } | null = null;

const builtIn = (slug: string) => {
  const file = slug.split("/")[1];
  return { light: `/showcase/${file}-light.svg`, dark: `/showcase/${file}-dark.svg` };
};

async function saved(slug: string) {
  const [owner, name] = slug.split("/");
  const repo = await getRepo(owner, name);
  return repo && (await servedAnalysis(repo.id, repo.latestSha));
}

/**
 * What the homepage shows: the same saved maps a visitor finds when they click through. The built-in copies stand in
 * when there is no database (the build), no map yet, or a map without everything the page points at.
 */
export async function liveShowcase(now = Date.now()): Promise<{ map: Showcase; pictures: Pictures }> {
  if (kept && now - kept.at < KEEP_MS) return kept.value;
  const value = { map: BUILT_IN, pictures: Object.fromEntries(SHOWCASE_MAPS.map((m) => [m.slug, builtIn(m.slug)])) as Pictures };
  if (!dbEnabled()) return value;
  try {
    await db();
    const a = await saved(SHOWCASE_REPO);
    if (a?.layout) for (const flow of a.insights?.flows ?? []) {
      const live = makeShowcase({ sha: a.sha, graph: a.graph, layout: a.layout, flow });
      if (!live) continue;
      value.map = live;
      break;
    }
    for (const { slug } of SHOWCASE_MAPS) {
      const m = await saved(slug);
      if (!m?.layout) continue;
      const [owner, name] = slug.split("/");
      const url = (theme: string) => `/api/repos/picture?${new URLSearchParams({ owner, name, sha: m.sha, theme })}`;
      value.pictures[slug] = { light: url("light"), dark: url("dark") };
    }
    kept = { at: now, value };
  } catch (err) {
    console.error("[showcase] using the built-in maps:", (err as Error).message);
  }
  return value;
}

/** For tests. */
export const forgetShowcase = () => void (kept = null);
