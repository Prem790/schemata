import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api";
import { type Box, LAYERS, type Layer, type Point, type RepoGraph, type RepoLayout, type RepoPart } from "./graph";
import { LAYOUT, boxSize, overlaps, placeLabels, placeTitle, titlePlate } from "./layoutGeometry";
import { alternatives } from "./layoutSearch";
export { LAYOUT, boxSize, placeLabels };
const ROW: Record<Layer, number> = { actor: 0, entry: 1, core: 2, engine: 3, data: 4, external: 5 };

async function layeredLayout(graph: RepoGraph, constrained = true): Promise<RepoLayout> {
  const layerOf = new Map(graph.groups.map((g) => [g.id, g.layer ?? (g.id === "actors" ? "actor" : "core")] as const));
  // Groups in layer order (the model's order within a layer); each is a partition, actors first.
  const ordered = [...graph.groups].sort(
    (a, b) => ROW[layerOf.get(a.id)!] - ROW[layerOf.get(b.id)!] || graph.groups.indexOf(a) - graph.groups.indexOf(b),
  );
  const partition = new Map(ordered.map((g, i) => [g.id, i]));
  const isActor = (p: RepoPart) => p.kind === "actor" || layerOf.get(p.group) === "actor";

  // Parts in group order, so ELK keeps a group's parts together within its rows.
  const parts = [...graph.parts].sort((a, b) => (partition.get(a.group) ?? 99) - (partition.get(b.group) ?? 99));
  const isExternal = (p: RepoPart) => p.kind === "external" || layerOf.get(p.group) === "external";
  const children: ElkNode[] = parts.map((p) => ({
    id: p.id,
    ...boxSize(isActor(p) ? { ...p, kind: "actor" } : p),
    layoutOptions: {
      ...(!constrained ? {} : { "elk.partitioning.partition": String(partition.get(p.group) ?? ordered.length) }),
      // Every actor in the top row, every outside service in the bottom row.
      ...(!constrained ? {} : isActor(p)
        ? { "elk.layered.layering.layerConstraint": "FIRST" }
        : isExternal(p) && !graph.edges.some((e) => e.from === p.id)
          ? { "elk.layered.layering.layerConstraint": "LAST" }
          : {}),
    },
  }));
  // Labels are placed on the lines afterwards (placeLabels), so they don't widen the layout.
  const edges: ElkExtendedEdge[] = graph.edges.map((e, i) => ({ id: `e${i}`, sources: [e.from], targets: [e.to] }));

  const root = await new ELK().layout({
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.partitioning.activate": String(constrained),
      // One diagram even when some parts aren't connected to the rest: laid out apart, they ignored the rows and their
      // group areas stretched across the whole diagram.
      "elk.separateConnectedComponents": "false",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.spacing.nodeNodeBetweenLayers": "76",
      "elk.spacing.nodeNode": "44",
      "elk.layered.spacing.edgeNodeBetweenLayers": "22",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "14",
      "elk.spacing.edgeEdge": "16",
      "elk.spacing.edgeNode": "22",
      "elk.spacing.componentComponent": "60",
      "elk.layered.mergeEdges": "false",
      "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
      "elk.layered.thoroughness": "20",
      "elk.padding": "[top=0,left=0,bottom=0,right=0]",
    },
    children,
    edges,
  });

  const boxes: Record<string, Box> = {};
  for (const n of root.children ?? []) boxes[n.id] = { x: n.x ?? 0, y: n.y ?? 0, width: n.width ?? 0, height: n.height ?? 0 };

  // Group areas around their parts (actors stand on their own, with no area).
  const groups: Record<string, Box> = {};
  for (const g of graph.groups) {
    if (layerOf.get(g.id) === "actor") continue;
    const mine = graph.parts
      .filter((p) => p.group === g.id && !isActor(p))
      .map((p) => boxes[p.id])
      .filter(Boolean);
    if (!mine.length) continue;
    const x1 = Math.min(...mine.map((b) => b.x)) - LAYOUT.bandSide;
    const y1 = Math.min(...mine.map((b) => b.y)) - LAYOUT.bandTop;
    const x2 = Math.max(...mine.map((b) => b.x + b.width)) + LAYOUT.bandSide;
    const y2 = Math.max(...mine.map((b) => b.y + b.height)) + LAYOUT.bandBottom;
    groups[g.id] = { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
  }

  type Section = { startPoint: Point; endPoint: Point; bendPoints?: Point[] };
  type OutEdge = { id: string; sections?: Section[] };
  const routed = new Map(((root.edges ?? []) as OutEdge[]).map((e) => [e.id, e]));
  const routes = graph.edges.map((e, i) => {
    const sec = routed.get(`e${i}`)?.sections?.[0];
    return sec ? simplify([sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint]) : straight(boxes[e.from], boxes[e.to]);
  });
  // Group titles are obstacles too, so a label never covers one.
  const titles = graph.groups.flatMap((g) => {
    const b = groups[g.id];
    return b ? [titlePlate(g.label, b)] : [];
  });
  const labels = placeLabels(
    graph.edges.map((e, i) => ({ text: e.label, points: routes[i], secondary: !!e.secondary, within: sharedArea(graph, groups, e) })),
    [...Object.values(boxes), ...titles],
    undefined,
    Object.values(groups),
  );
  const outEdges: RepoLayout["edges"] = graph.edges.map((e, i) => ({ from: e.from, to: e.to, points: routes[i], label: labels[i] }));

  // Move everything so the diagram starts at (margin, margin).
  const all: Box[] = [...Object.values(boxes), ...Object.values(groups), ...outEdges.flatMap((e) => (e.label ? [e.label] : []))];
  const pts = outEdges.flatMap((e) => e.points);
  const minX = Math.min(...all.map((b) => b.x), ...pts.map((p) => p.x)) - LAYOUT.margin;
  const minY = Math.min(...all.map((b) => b.y), ...pts.map((p) => p.y)) - LAYOUT.margin;
  const maxX = Math.max(...all.map((b) => b.x + b.width), ...pts.map((p) => p.x)) + LAYOUT.margin;
  const maxY = Math.max(...all.map((b) => b.y + b.height), ...pts.map((p) => p.y)) + LAYOUT.margin;
  const shift = (b: Box): Box => ({ x: round(b.x - minX), y: round(b.y - minY), width: round(b.width), height: round(b.height) });
  const shiftP = (p: Point): Point => ({ x: round(p.x - minX), y: round(p.y - minY) });

  return {
    v: 2,
    width: Math.ceil(maxX - minX),
    height: Math.ceil(maxY - minY),
    groups: Object.fromEntries(Object.entries(groups).map(([k, b]) => [k, shift(b)])),
    parts: Object.fromEntries(Object.entries(boxes).map(([k, b]) => [k, shift(b)])),
    edges: outEdges.map((e) => ({ ...e, points: e.points.map(shiftP), label: e.label ? shift(e.label) : null })),
  };
}

/** The most an area grows on one side to make room for its title. */
const TITLE_ROOM = 150;

/**
 * Widens an area whose title an arrow runs through, until the title fits beside the arrow. No box, arrow or label
 * moves. An area with no free room around it keeps its size.
 */
export function clearTitles(graph: RepoGraph, layout: RepoLayout): RepoLayout {
  const lines = layout.edges.map((e, i) => ({ points: e.points, secondary: graph.edges[i].secondary }));
  const labels = layout.edges.flatMap((e, i) => (e.label && !graph.edges[i].secondary ? [e.label] : []));
  const groups = { ...layout.groups };
  for (const { id, label } of graph.groups) {
    const area = groups[id];
    if (!area || !placeTitle(label, area, lines, labels).crossed) continue;
    const taken = [
      ...Object.entries(groups).flatMap(([other, b]) => (other === id ? [] : [b])),
      ...graph.parts.flatMap((p) => (p.group === id ? [] : [layout.parts[p.id]])),
    ];
    let best: { box: Box; cost: number } | null = null;
    for (let more = 6; more <= TITLE_ROOM; more += 6) {
      // Both sides alike keeps the boxes in the middle; one side is for where the other has no room.
      for (const [left, right] of [[more, more], [more, 0], [0, more]]) {
        const cost = left && right ? more : more * 1.6;
        if (best && cost >= best.cost) continue;
        const box = { ...area, x: area.x - left, width: area.width + left + right };
        if (taken.some((b) => overlaps(box, b, 12)) || labels.some((l) => overlaps(box, l, 0) && !overlaps(area, l, 0))) continue;
        if (!placeTitle(label, box, lines, labels).crossed) best = { box, cost };
      }
    }
    if (best) groups[id] = best.box;
  }
  // The widened areas may reach past the old edges.
  const boxes = Object.values(groups);
  const dx = Math.max(0, LAYOUT.margin - Math.min(...boxes.map((b) => b.x)));
  const width = Math.ceil(Math.max(layout.width, ...boxes.map((b) => b.x + b.width + LAYOUT.margin)) + dx);
  const move = <T extends { x: number }>(b: T): T => (dx ? { ...b, x: round(b.x + dx) } : b);
  const all = (r: Record<string, Box>) => Object.fromEntries(Object.entries(r).map(([k, b]) => [k, move(b)]));
  return {
    ...layout,
    width,
    groups: all(groups),
    parts: all(layout.parts),
    edges: layout.edges.map((e) => ({ ...e, points: e.points.map(move), label: e.label ? move(e.label) : e.label })),
  };
}

/** The area an arrow stays in, when both its ends are in the same one. */
export function sharedArea(graph: RepoGraph, groups: Record<string, Box>, edge: { from: string; to: string }): Box | undefined {
  const group = (id: string) => graph.parts.find((p) => p.id === id)?.group ?? "";
  return group(edge.from) === group(edge.to) ? groups[group(edge.from)] : undefined;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Drops points that don't turn (ELK sometimes returns them), so rounded corners are drawn only where the line bends. */
function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const a = out[out.length - 2];
    const b = out[out.length - 1];
    if (b && Math.abs(b.x - p.x) < 0.5 && Math.abs(b.y - p.y) < 0.5) continue;
    if (a && b && ((Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - p.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - p.y) < 0.5)))
      out[out.length - 1] = p;
    else out.push(p);
  }
  return out;
}

/** A plain line between two boxes, bottom to top, when ELK gives no route. */
function straight(a: Box | undefined, b: Box | undefined): Point[] {
  if (!a || !b) return [];
  return [
    { x: a.x + a.width / 2, y: a.y + a.height },
    { x: b.x + b.width / 2, y: b.y },
  ];
}

/**
 * Readability checks used by the tests (and logged by the worker): how wide the diagram is for its height, arrows
 * passing through a box that isn't one of their ends, and arrow crossings.
 */
export function layoutQuality(graph: RepoGraph, layout: RepoLayout, allArrows = false) {
  const boxes = graph.parts.map((p) => ({ id: p.id, b: layout.parts[p.id] })).filter((x) => x.b);
  let throughBoxes = 0;
  const segments: { a: Point; b: Point; edge: number }[] = [];
  layout.edges.forEach((e, i) => {
    if (!allArrows && graph.edges[i]?.secondary) return;
    for (let k = 0; k + 1 < e.points.length; k++) {
      const a = e.points[k];
      const b = e.points[k + 1];
      segments.push({ a, b, edge: i });
      for (const { id, b: box } of boxes) {
        if (id === e.from || id === e.to) continue;
        if (segmentHitsBox(a, b, box, 2)) throughBoxes++;
      }
    }
  });
  let crossings = 0;
  for (let i = 0; i < segments.length; i++) {
    for (let j = i + 1; j < segments.length; j++) {
      if (segments[i].edge !== segments[j].edge && properCross(segments[i], segments[j])) crossings++;
    }
  }
  const lengths = layout.edges.map((e) =>
    e.points.slice(1).reduce((sum, p, i) => sum + Math.abs(p.x - e.points[i].x) + Math.abs(p.y - e.points[i].y), 0),
  );
  return {
    aspect: layout.width / Math.max(1, layout.height),
    throughBoxes,
    crossings,
    totalLength: lengths.reduce((a, b) => a + b, 0),
    longest: Math.max(0, ...lengths),
  };
}

function segmentHitsBox(a: Point, b: Point, box: Box, inset: number): boolean {
  const x1 = box.x + inset;
  const y1 = box.y + inset;
  const x2 = box.x + box.width - inset;
  const y2 = box.y + box.height - inset;
  if (Math.abs(a.x - b.x) < 0.5) return a.x > x1 && a.x < x2 && Math.max(a.y, b.y) > y1 && Math.min(a.y, b.y) < y2;
  if (Math.abs(a.y - b.y) < 0.5) return a.y > y1 && a.y < y2 && Math.max(a.x, b.x) > x1 && Math.min(a.x, b.x) < x2;
  return false;
}

function properCross(s: { a: Point; b: Point }, t: { a: Point; b: Point }): boolean {
  const sv = Math.abs(s.a.x - s.b.x) < 0.5;
  const tv = Math.abs(t.a.x - t.b.x) < 0.5;
  if (sv === tv) return false;
  const v = sv ? s : t;
  const h = sv ? t : s;
  const x = v.a.x;
  const y = h.a.y;
  return (
    x > Math.min(h.a.x, h.b.x) + 0.5 &&
    x < Math.max(h.a.x, h.b.x) - 0.5 &&
    y > Math.min(v.a.y, v.b.y) + 0.5 &&
    y < Math.max(v.a.y, v.b.y) - 0.5
  );
}

export { LAYERS };

// Static evidence, fan-in and entry points are more important than hover-only dependencies.
function priorities(g: RepoGraph) {
  const actors = new Set(g.parts.filter((p) => p.kind === "actor").map((p) => p.id));
  const inputs = new Map<string, number>();
  for (const e of g.edges) if (!e.secondary) inputs.set(e.to, (inputs.get(e.to) ?? 0) + 1);
  return g.edges.map((e) =>
    e.secondary
      ? 0.35
      : 1 + (e.primary ? 2.5 : 0) + (actors.has(e.from) ? 1 : 0) + Math.min(0.5, (inputs.get(e.to) ?? 0) / 10) + Math.min(0.6, Math.log2(1 + (e.weight ?? 0)) / 5),
  );
}

/** Weights for hover-only arrows: a third of a visible crossing; a box hit costs like a few visible crossings. */
export const HIDDEN_CROSSING = 150;
export const HIDDEN_THROUGH = 4000;

function score(g: RepoGraph, l: RepoLayout, importance: number[]) {
  const q = layoutQuality(g, l);
  // Arrows shown only on hover still have routes: count their crossings and box hits too, at a lower weight, so
  // hovering a box doesn't reveal a tangle the chosen layout never paid for.
  const all = g.edges.some((e) => e.secondary) ? layoutQuality(g, l, true) : q;
  const hidden = { crossings: all.crossings - q.crossings, through: all.throughBoxes - q.throughBoxes };
  // Preserve a single row for the people and services framing the diagram when space permits.
  const wrapped = g.groups.filter((group) => {
    if (group.layer !== "actor" && group.layer !== "external") return false;
    const members = g.parts.filter((p) => p.group === group.id);
    return members.length <= 7 && new Set(members.map((p) => l.parts[p.id].y)).size > 1;
  }).length;
  const areas = Object.values(l.groups);
  const collisions = areas.filter((a, i) => areas.slice(i + 1).some((b) => overlaps(a, b, 0))).length;
  // Arrows that still run through an area's title once the title has moved to its best spot.
  const lines = l.edges.map((e, i) => ({ points: e.points, secondary: g.edges[i].secondary }));
  const texts = l.edges.flatMap((e, i) => (e.label && !g.edges[i].secondary ? [e.label] : []));
  const titles = g.groups.reduce((n, t) => n + (l.groups[t.id] ? placeTitle(t.label, l.groups[t.id], lines, texts).crossed : 0), 0);
  const labels = l.edges.filter((e, i) => !e.label && g.edges[i].label && !g.edges[i].secondary).length;
  // Score a shared stored layout across laptop, wide desktop and portrait workspaces.
  const fit = [[1360, 720, 0.45], [1840, 880, 0.35], [720, 960, 0.2]]
    .reduce((sum, [w, h, weight]) => sum + weight * Math.min(1.45, w / l.width, h / l.height), 0);
  const imbalance = Math.max(0, Math.abs(Math.log(q.aspect / 1.55)) - 0.25);
  const group = new Map(g.parts.map((p) => [p.id, p.group]));
  let routes = 0;
  // A local relationship should read inside its band, clear of unrelated arrows.
  for (const [i, e] of l.edges.entries()) {
    const label = e.label;
    if (label && !g.edges[i].secondary) {
      const id = group.get(e.from);
      const band = id && id === group.get(e.to) ? l.groups[id] : undefined;
      if (
        band &&
        (label.y < band.y ||
          label.y + label.height > band.y + band.height ||
          label.x < band.x ||
          label.x + label.width > band.x + band.width)
      )
        routes += 1150;
      for (const [j, other] of l.edges.entries()) {
        if (j === i || g.edges[j].secondary) continue;
        if (other.points.some((a, k) => k > 0 && segmentHitsBox(other.points[k - 1], a, label, 0))) routes += 700;
      }
    }
    for (const [k, p] of e.points.slice(1).entries()) {
      const a = e.points[k];
      routes += importance[i] * ((Math.abs(p.x - a.x) + Math.abs(p.y - a.y)) / 15 + (k ? 6 : 0));
    }
  }
  return (
    100000 * (collisions + q.throughBoxes) +
    6000 * wrapped +
    Math.max(0, l.width - 1352) * 46 +
    labels * 2500 +
    titles * 700 +
    q.crossings * 1200 +
    hidden.crossings * HIDDEN_CROSSING +
    hidden.through * HIDDEN_THROUGH +
    routes +
    q.longest / 3 +
    Math.max(0, q.aspect - 1.6, 0.5 - q.aspect) * 95000 +
    imbalance * 2100 -
    fit * 2300 +
    Math.max(0, l.height - 1120) * 2 +
    // Taller than this, a laptop no longer shows the whole map at a readable size.
    Math.max(0, l.height - 1400) * 12
  );
}

function complete(graph: RepoGraph, layout: RepoLayout) {
  const positive = (n: number) => Number.isFinite(n) && n > 0;
  const point = (p: Point) => Number.isFinite(p.x) && Number.isFinite(p.y);
  const box = (b: Box) => b && point(b) && positive(b.width) && positive(b.height);
  return positive(layout.width) && positive(layout.height) &&
    graph.parts.every(p => box(layout.parts[p.id])) &&
    Object.values(layout.groups).every(box) &&
    layout.edges.length === graph.edges.length &&
    graph.edges.every(({ from, to }, i) => {
      const e = layout.edges[i];
      return e?.from === from && e.to === to && e.points.length >= 2 &&
        e.points.every(point) && (!e.label || box(e.label));
    });
}

/** Independent routers. A rejected constraint or a failed search must not discard a usable diagram. */
/** Hide redundant relationships only. Preserve every visible actor path destination and
 * each connected component, even when a spanning tree alone exceeds the budget. */
export function simplifyCandidate(graph:RepoGraph, layout:RepoLayout) {
  const edges = graph.edges.map(e=>({...e}));
  const candidate = {...graph,edges};
  let count = edges.filter(e=>!e.secondary).length;
  let crossings = layoutQuality(candidate,layout).crossings;
  if(count<=26 && crossings<=12) return candidate;
  const reach = (roots:string[], undirected=false) => {
    const seen=new Set(roots);
    for(const id of seen) for(const e of edges) if(!e.secondary){
      if(e.from===id) seen.add(e.to);
      if(undirected && e.to===id) seen.add(e.from);
    }
    return seen;
  };
  const actors=graph.parts.filter(p=>p.kind==="actor").map(p=>p.id);
  const size=reach(actors).size;
  const weak=edges.filter(e=>!e.secondary).sort((a,b)=>
    Number(!!a.primary)-Number(!!b.primary) || Number(a.source==="code")-Number(b.source==="code") || (a.weight??1)-(b.weight??1));
  for(const e of weak){
    if(count<=26 && crossings<=12) break;
    e.secondary=true;
    if(reach(actors).size!==size || !reach([e.from],true).has(e.to)){
      e.secondary=false;
      continue;
    }
    const next=layoutQuality(candidate,layout).crossings;
    if(count<=26 && next>=crossings){e.secondary=false;continue;}
    count--;
    crossings=next;
  }
  return candidate;
}

/** Compare fixed visibility, including hover routes. Never trade an actor path or
 * a label for fewer crossings. The search reuses routes already computed. */
export function refineRoutes(graph: RepoGraph, original: RepoLayout, candidates: Iterable<RepoLayout>): RepoLayout {
  function metrics(layout:RepoLayout){
    const visible=layoutQuality(graph,layout);
    const all=layoutQuality(graph,layout,true);
    const groups=Object.values(layout.groups);
    return {
      visible:visible.crossings, all:all.crossings,
      hits:all.throughBoxes, visibleHits:visible.throughBoxes,
      missing:layout.edges.filter((edge,i)=>!edge.label && graph.edges[i].label && !graph.edges[i].secondary).length,
      overlap:groups.filter((b,i)=>groups.slice(i+1).some(other=>overlaps(b,other,0))).length,
      wraps:graph.groups.filter(g=>g.layer==="actor"||g.layer==="external").reduce((n,g)=>n+new Set(graph.parts.filter(p=>p.group===g.id).map(p=>layout.parts[p.id].y)).size,0),
      length:all.totalLength,
      cost:visible.crossings*3+all.crossings
    };
  }
  let best=original;
  const initial=metrics(original);
  let value=initial.cost;
  if(!value)return best;
  for(const layout of candidates){
    if(layout===original || layout.width>original.width*1.1 || layout.height>original.height*1.1 || !complete(graph,layout))continue;
    const q=metrics(layout);
    if(q.cost>=value || q.visible>initial.visible || q.all>initial.all || q.hits>initial.hits ||
      q.visibleHits>initial.visibleHits || q.missing>initial.missing || q.overlap>initial.overlap ||
      q.wraps>initial.wraps || q.length>initial.length*1.15)continue;
    best=layout;
    value=q.cost;
  }
  return best;
}

export async function layoutGraph(graph: RepoGraph, selectVisibility=false): Promise<RepoLayout> {
  const importance = priorities(graph);
  let best: RepoLayout | undefined;
  let cost = Infinity;
  let selected = graph;
  const candidates: RepoLayout[] = [];
  const failed = (source: string, error: unknown) =>
    console.warn("[repo] layout candidate failed", source, error instanceof Error ? error.message : error);
  function consider(found: RepoLayout) {
    if (!complete(graph, found)) return;
    const candidate = clearTitles(graph, found);
    if (selectVisibility) candidates.push(candidate);
    const view = selectVisibility ? simplifyCandidate(graph,candidate) : graph;
    const hidden = view.edges.filter((e,i)=>e.secondary && !graph.edges[i].secondary).length;
    const value = score(view, candidate, importance) + hidden * 650;
    if (Number.isFinite(value) && value < cost) {
      selected = view;
      best = candidate;
      cost = value;
    }
  }
  try {
    consider(await layeredLayout(graph));
  } catch (error) {
    failed("layered", error);
  }
  try {
    for (const candidate of alternatives(graph, importance)) {
      try {
        consider(candidate);
      } catch (error) {
        failed("grid", error);
      }
    }
  } catch (error) {
    failed("grid search", error);
  }
  // The grid search skips large graphs. Retry without row pins or partitions only as a last resort.
  if (!best) {
    try {
      consider(await layeredLayout(graph, false));
    } catch (error) {
      failed("unconstrained", error);
    }
  }
  if (!best) throw new Error("Could not lay out the repository diagram. Please try again.");
  if (!selectVisibility) return best;
  graph.edges = selected.edges;
  return refineRoutes(graph, best, candidates);
}
