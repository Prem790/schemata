import type { DiagramEdge, DiagramNode, DiagramShapes } from "./draw";
import type { RepoGraph } from "./graph";
import { BOX, labelLines } from "./layoutText";

export function findParts(graph: RepoGraph, query: string) {
  const q = query.trim().toLowerCase();
  const groups = new Map(graph.groups.map((g) => [g.id, g.label]));
  return graph.parts.map((p) => {
    const label = p.label.toLowerCase();
    const score = label === q ? 4 : label.startsWith(q) ? 3 : label.includes(q) ? 2 :
      [p.main, ...p.paths, groups.get(p.group)].some((s) => s?.toLowerCase().includes(q)) ? 1 : 0;
    return { p, score };
  }).filter((x) => x.score).sort((a,b) => b.score - a.score).map(({p}) => p);
}

/** Reuse the worker's exact coordinates. Only edges touching a folded group need a new route. */
export function exploreShapes(base: DiagramShapes, graph: RepoGraph, folded: Set<string>, isolate: string | null): DiagramShapes {
  if (!folded.size && !isolate) return base;
  const owner = new Map(graph.parts.map((p) => [p.id, p.group]));
  const kept = new Set([isolate]);
  if (isolate) for (const e of base.edges) {
    if (e.from === isolate) kept.add(e.to);
    if (e.to === isolate) kept.add(e.from);
  }
  const visible = base.nodes.filter((n) => !isolate || kept.has(n.id));
  const nodes: DiagramNode[] = [];
  const ids = new Map<string,string>();
  const bands = base.bands.filter((b) => {
    const members = visible.filter((n) => owner.get(n.id) === b.id);
    if (!members.length) return false;
    if (!folded.has(b.id) || isolate) return true;
    const id = "group:" + b.id;
    const width = Math.min(b.width, 250), height = Math.min(b.height, 68);
    nodes.push({ id, x:b.x+(b.width-width)/2, y:b.y+(b.height-height)/2, width, height,
      label:b.label, lines:labelLines(b.label, width-BOX.textX-BOX.pad), sub:members.length + (members.length === 1 ? " part" : " parts"),
      layer:b.layer, description:"Expand " + b.label, shape:"part", badge:null, icon:"core" });
    for (const n of members) ids.set(n.id,id);
    return false;
  });
  nodes.push(...visible.filter((n) => !ids.has(n.id)));
  const boxes = new Map(nodes.map((n) => [n.id,n]));
  const edges = new Map<string,DiagramEdge>();
  for (const e of base.edges) {
    if (isolate && e.from !== isolate && e.to !== isolate) continue;
    const from = ids.get(e.from) ?? e.from, to = ids.get(e.to) ?? e.to;
    const a = boxes.get(from), b = boxes.get(to);
    if (!a || !b || from === to) continue;
    const key = from + ">" + to;
    if (from === e.from && to === e.to) { edges.set(key,e); continue; }
    const prev = edges.get(key);
    if (prev) { prev.dashed &&= e.dashed; prev.primary ||= e.primary; continue; }
    const x = a.x+a.width/2, y = a.y+a.height/2, u = b.x+b.width/2, v = b.y+b.height/2;
    const dx = u-x, dy = v-y;
    const inset = (n: DiagramNode) => .5 / Math.max(Math.abs(dx)/n.width, Math.abs(dy)/n.height, .001);
    const start = inset(a), end = inset(b);
    const d = "M"+(x+dx*start)+","+(y+dy*start)+" L"+(u-dx*end)+","+(v-dy*end);
    edges.set(key,{...e,from,to,d,label:null,secondary:false});
  }
  return {...base,nodes,bands,edges:[...edges.values()]};
}
