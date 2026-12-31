import { dbEnabled } from "@/lib/db/pool";
import { getRepo, servedAnalysis } from "@/lib/db/repos";
import { linkCard } from "@/lib/og/card";
import { parseRepoName } from "./names";
import type { Theme } from "./palette";

export { OG_SIZE } from "@/lib/og/card";

/** Breaks a long name at its own marks, so a title never runs under the map. */
function titleLines(name: string, max: number): string[] {
  const lines = [""];
  for (const bit of name.match(/[^-_.]+[-_.]*|[-_.]+/g) ?? [name]) {
    if (lines[lines.length - 1] && (lines[lines.length - 1] + bit).length > max) lines.push("");
    lines[lines.length - 1] += bit;
  }
  return lines.flatMap((l) => l.match(new RegExp(`.{1,${max}}`, "g")) ?? []).slice(0, 3);
}

/** The first sentence when it says enough, otherwise as many words as fit. */
function shorten(text: string, max: number): string {
  const first = text.match(/^.{30,}?[.!?](?=\s)/)?.[0];
  if (first && first.length <= max) return first;
  return text.length <= max ? text : text.slice(0, max).replace(/\s+\S*$/, "").replace(/[,;:.]$/, "") + "…";
}

/**
 * The link-preview image for a repository page: its name, the one-line summary, and its real map (from the stored
 * layout, drawn by the shared renderer). Never calls GitHub.
 */
export async function repoOgImage(params: Promise<{ owner: string; repo: string }>, theme: Theme = "dark") {
  const p = await params;
  const n = parseRepoName(p.owner, p.repo);
  const repo = n && dbEnabled() ? await getRepo(n.owner, n.name).catch(() => null) : null;
  const a = repo ? await servedAnalysis(repo.id, repo.latestSha) : null;
  const owner = repo?.owner ?? n?.owner;
  const name = repo?.name ?? n?.name ?? "Schemata";
  const size = name.length <= 11 ? 76 : name.length <= 16 ? 56 : 46;
  return linkCard({
    title: titleLines(name, size === 76 ? 11 : size === 56 ? 16 : 18),
    titleSize: size,
    line: shorten(a?.graph.summary ?? repo?.description ?? "Architecture diagram of a GitHub repository", 135),
    foot: owner && `github.com/${owner}`,
    map: a?.layout ? { graph: a.graph, layout: a.layout } : null,
    theme,
  });
}
