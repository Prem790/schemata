import type { RepoAnalysis } from "@/lib/db/repos";
import { arrowSentence, moduleWords, proseTokens } from "./display";
import { LAYERS, type RepoGraph } from "./graph";
import { layerForKind } from "./palette";

/** What the repository page's panel shows, worked out from a saved analysis. No React and no browser here. */

type Notes = RepoAnalysis["insights"];
export type Flow = NonNullable<Notes>["flows"][number];
type FileRow = { path: string; description: string };

export const partLabel = (graph: RepoGraph, id: string) => graph.parts.find((p) => p.id === id)?.label ?? id;

/** Text from the model may name a part by its id. Show the label instead. */
export function readable(graph: RepoGraph, text: string): string {
  const labels = new Map(graph.parts.filter((p) => p.id.length > 2).map((p) => [p.id, p.label]));
  return proseTokens(text)
    .map((id) => labels.get(id) ?? moduleWords(id))
    .join("");
}

/** What happens in a step. Maps made before arrowSentence stored "<from> <label> <to>." for every arrow, so those are reworded here. */
export function stepText(graph: RepoGraph, flow: Flow, step: number): string {
  const { action, part } = flow.steps[step];
  const before = flow.steps[step - 1]?.part;
  const edge = before && graph.edges.find((e) => e.from === before && e.to === part);
  if (edge) {
    const [from, to] = [partLabel(graph, before), partLabel(graph, part)];
    if (action === `${from} ${edge.label} ${to}.`) return arrowSentence(from, edge.label, to);
  }
  return readable(graph, action);
}

/** Every path the analysis mentions, with its note, and the folders above them. */
export function fileRows(graph: RepoGraph, notes: Notes): FileRow[] {
  const tree = new Map<string, string>();
  for (const f of notes?.folders ?? []) tree.set(`${f.path.replace(/\/$/, "")}/`, f.description);
  for (const f of notes?.files ?? []) tree.set(f.path, f.description);
  for (const p of graph.parts) for (const path of p.paths) if (!tree.has(path)) tree.set(path, p.label);
  for (const path of [...tree.keys()]) {
    const pieces = path.replace(/\/$/, "").split("/");
    for (let i = 1; i < pieces.length; i++) {
      const folder = `${pieces.slice(0, i).join("/")}/`;
      if (!tree.has(folder)) tree.set(folder, "");
    }
  }
  return [...tree].sort(([a], [b]) => a.localeCompare(b)).map(([path, description]) => ({ path, description }));
}

export const depthOf = (path: string) => path.replace(/\/$/, "").split("/").length - 1;
export const fileTreeText = (rows: FileRow[]) => rows.map((r) => `${"  ".repeat(depthOf(r.path))}${r.path}  ${r.description}`).join("\n");

/** Whether the arrow into a step was read from the code. The first step has no arrow before it. */
export function stepEvidence(graph: RepoGraph, flow: Flow, step: number): string {
  if (!step) return "Where it starts";
  const [a, b] = [flow.steps[step - 1].part, flow.steps[step].part];
  if (a === b) return "The same part";
  const edges = graph.edges.filter((e) => (e.from === a && e.to === b) || (e.from === b && e.to === a));
  if (edges.some((e) => e.source === "code")) return "Seen in the code";
  if (edges.some((e) => e.source === "inferred")) return "Inferred, not seen in the code";
  return "No evidence recorded";
}

/** The parts an answer cites, by the files it names. Exact files first, then the closest folder. */
export function citedParts(graph: RepoGraph, paths: string[]): string[] {
  const ids = new Set<string>();
  for (const path of paths) {
    const exact = graph.parts.filter((p) => p.main === path || p.paths.includes(path));
    if (exact.length) {
      for (const p of exact) ids.add(p.id);
      continue;
    }
    let best = { id: "", length: 0 };
    for (const p of graph.parts)
      for (const folder of p.paths)
        if (folder.endsWith("/") && path.startsWith(folder) && folder.length > best.length) best = { id: p.id, length: folder.length };
    if (best.id) ids.add(best.id);
  }
  return [...ids];
}

/** The whole analysis as a Markdown file. */
export function guideMarkdown(o: { owner: string; name: string; graph: RepoGraph; notes: Notes; url: string }): string {
  const { graph, notes } = o;
  const words = (s: string) => readable(graph, s);
  return [
    `# ${o.owner}/${o.name}`,
    graph.summary,
    ...graph.howItWorks.map(words),
    "## Structure",
    "~~~",
    fileTreeText(fileRows(graph, notes)),
    "~~~",
    "## Components",
    ...graph.parts.map((p) => `- ${p.label} — ${p.description}`),
    "## Flows",
    ...(notes?.flows ?? []).map((f) => `### ${words(f.title)}\n${f.steps.map((s, i) => `${i + 1}. ${partLabel(graph, s.part)} — ${stepText(graph, f, i)}`).join("\n")}`),
    o.url,
  ].join("\n\n");
}

/** Groups from top to bottom of the map: the people first, outside services last. */
export function byLayer(groups: RepoGraph["groups"]): RepoGraph["groups"] {
  const place = (g: RepoGraph["groups"][number]) => LAYERS.indexOf(g.layer ?? layerForKind(g.kind));
  return [...groups].sort((a, b) => place(a) - place(b));
}
