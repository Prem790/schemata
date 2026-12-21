import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkNode } from "elkjs/lib/elk-api";
import type { RepoGraph, RepoLayout } from "./graph";

const PART_HEIGHT = 56;
const partWidth = (label: string) => Math.max(150, Math.min(260, 32 + label.length * 7.5));

/**
 * Places groups and parts with ELK (layered, left to right), once, in the worker; the page only draws the result, so
 * ELK never reaches the browser. Part positions are relative to their group.
 */
export async function layoutGraph(graph: RepoGraph): Promise<RepoLayout> {
  const elk = new ELK();
  const input: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.hierarchyHandling": "INCLUDE_CHILDREN",
      "elk.layered.spacing.nodeNodeBetweenLayers": "70",
      "elk.spacing.nodeNode": "28",
      "elk.spacing.componentComponent": "50",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
    },
    children: graph.groups.map((g) => ({
      id: `g:${g.id}`,
      layoutOptions: { "elk.padding": "[top=40,left=18,bottom=18,right=18]", "elk.algorithm": "layered", "elk.direction": "DOWN" },
      children: graph.parts.filter((p) => p.group === g.id).map((p) => ({ id: `p:${p.id}`, width: partWidth(p.label), height: PART_HEIGHT })),
    })),
    edges: graph.edges.map((e, i) => ({ id: `e${i}`, sources: [`p:${e.from}`], targets: [`p:${e.to}`] })),
  };
  const root = await elk.layout(input);

  const layout: RepoLayout = { width: Math.ceil(root.width ?? 0), height: Math.ceil(root.height ?? 0), groups: {}, parts: {}, edges: [] };
  for (const g of root.children ?? []) {
    layout.groups[g.id.slice(2)] = { x: g.x ?? 0, y: g.y ?? 0, width: g.width ?? 0, height: g.height ?? 0 };
    for (const p of g.children ?? []) layout.parts[p.id.slice(2)] = { x: p.x ?? 0, y: p.y ?? 0, width: p.width ?? 0, height: p.height ?? 0 };
  }
  // Edge routes, in the whole diagram's coordinates (from the parts' absolute centres when ELK gives no route).
  const abs = (id: string) => {
    const p = layout.parts[id];
    const g = layout.groups[graph.parts.find((x) => x.id === id)!.group];
    return { x: g.x + p.x, y: g.y + p.y, w: p.width, h: p.height };
  };
  const elkEdges = (root.edges ?? []) as { id: string; sections?: { startPoint: { x: number; y: number }; endPoint: { x: number; y: number }; bendPoints?: { x: number; y: number }[] }[] }[];
  graph.edges.forEach((e, i) => {
    const sec = elkEdges.find((x) => x.id === `e${i}`)?.sections?.[0];
    if (sec) layout.edges.push({ from: e.from, to: e.to, points: [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint] });
    else {
      const a = abs(e.from);
      const b = abs(e.to);
      layout.edges.push({ from: e.from, to: e.to, points: [{ x: a.x + a.w, y: a.y + a.h / 2 }, { x: b.x, y: b.y + b.h / 2 }] });
    }
  });
  return layout;
}
