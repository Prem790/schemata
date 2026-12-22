import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkExtendedEdge, ElkNode } from "elkjs/lib/elk-api";
import { type Box, LAYERS, type Layer, type Point, type RepoGraph, type RepoLayout, type RepoPart } from "./graph";
import { BOX, badgeOf, subtitleOf, textWidth } from "./layoutText";

/**
 * Lays the diagram out top to bottom, once, in the worker (ELK never reaches the browser).
 *
 * The parts form one flat graph (no nested group boxes, which made ELK route arrows through long shared corridors).
 * Each group is a partition, ordered by layer: actors, then entry, core, engines, data and outside services, so every
 * group gets its own band of rows. The coloured group areas are drawn afterwards around their parts. Arrows are routed
 * orthogonally with room between them, and their labels are placed by ELK so they never overlap a box or each other.
 * Everything is in the whole diagram's coordinates (layout v2).
 */

export const LAYOUT = {
  partHeight: 58,
  actorHeight: 40,
  externalHeight: 50,
  minWidth: 156,
  maxWidth: 250,
  /** Room inside a group area around its parts: the title above, padding on the sides. */
  bandTop: 32,
  bandSide: 18,
  bandBottom: 16,
  margin: 8,
} as const;

const ROW: Record<Layer, number> = { actor: 0, entry: 1, core: 2, engine: 3, data: 4, external: 5 };

/**
 * A box's size: room for the icon and the label, and for the main file's name with the file-count badge, within
 * the minimum and maximum widths (longer names are cut with "…" when drawn).
 */
export function boxSize(part: Pick<RepoPart, "kind" | "label" | "main" | "paths" | "fileCount">): { width: number; height: number } {
  const sub = subtitleOf(part);
  const badge = badgeOf(part);
  const labelRow = BOX.textX + textWidth(part.label, 13.5) + BOX.pad + 8;
  const subRow = sub ? BOX.textX + textWidth(sub, 11.5) + (badge ? BOX.badgeGap + badge.width : 0) + BOX.pad + 4 : 0;
  const content = Math.max(labelRow, subRow);
  const width = Math.round(Math.max(part.kind === "actor" ? 120 : LAYOUT.minWidth, Math.min(LAYOUT.maxWidth, content)));
  const height = part.kind === "actor" ? LAYOUT.actorHeight : part.kind === "external" || !sub ? LAYOUT.externalHeight : LAYOUT.partHeight;
  return { width, height };
}

/** Room taken by a group's title (drawn in small capitals at its top left). */
export const titleWidth = (label: string) => Math.round(label.length * 8.2 + 32);

const labelSize = (text: string) => ({ width: Math.round(textWidth(text, 11) + 12), height: 18 });

export async function layoutGraph(graph: RepoGraph): Promise<RepoLayout> {
  const layerOf = new Map(graph.groups.map((g) => [g.id, g.layer ?? (g.id === "actors" ? "actor" : "core")] as const));
  // Groups in layer order (the model's order within a layer); each is a partition, actors first.
  const ordered = [...graph.groups].sort((a, b) => ROW[layerOf.get(a.id)!] - ROW[layerOf.get(b.id)!] || graph.groups.indexOf(a) - graph.groups.indexOf(b));
  const partition = new Map(ordered.map((g, i) => [g.id, i]));
  const isActor = (p: RepoPart) => p.kind === "actor" || layerOf.get(p.group) === "actor";

  // Parts in group order, so ELK keeps a group's parts together within its rows.
  const parts = [...graph.parts].sort((a, b) => (partition.get(a.group) ?? 99) - (partition.get(b.group) ?? 99));
  const isExternal = (p: RepoPart) => p.kind === "external" || layerOf.get(p.group) === "external";
  const children: ElkNode[] = parts.map((p) => ({
    id: p.id,
    ...boxSize(isActor(p) ? { ...p, kind: "actor" } : p),
    layoutOptions: {
      "elk.partitioning.partition": String(partition.get(p.group) ?? ordered.length),
      // Every actor in the top row, every outside service in the bottom row.
      ...(isActor(p) ? { "elk.layered.layering.layerConstraint": "FIRST" } : isExternal(p) ? { "elk.layered.layering.layerConstraint": "LAST" } : {}),
    },
  }));
  // Labels are placed on the lines afterwards (placeLabels), so they don't widen the layout.
  const edges: ElkExtendedEdge[] = graph.edges.map((e, i) => ({ id: `e${i}`, sources: [e.from], targets: [e.to] }));

  const root = await new ELK().layout({
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "DOWN",
      "elk.partitioning.activate": "true",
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
    const mine = graph.parts.filter((p) => p.group === g.id && !isActor(p)).map((p) => boxes[p.id]).filter(Boolean);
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
    return b ? [{ x: b.x, y: b.y, width: Math.min(b.width, titleWidth(g.label)), height: LAYOUT.bandTop - 4 }] : [];
  });
  const labels = placeLabels(
    graph.edges.map((e, i) => ({ text: e.label, points: routes[i], secondary: !!e.secondary })),
    [...Object.values(boxes), ...titles],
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

const round = (n: number) => Math.round(n * 10) / 10;

const overlaps = (a: Box, b: Box, gap = 3) =>
  a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;

/**
 * Puts each arrow's label on its line (centred on a straight piece, with a background when drawn), choosing the first
 * spot that covers no box and no label already placed: the longest pieces first, at the middle, then nearer either
 * end. Main arrows are placed before secondary ones, so the arrows shown by default get the best spots.
 */
export function placeLabels(edges: { text: string; points: Point[]; secondary: boolean }[], boxes: Box[]): (Box | null)[] {
  const placed: Box[] = [];
  const out: (Box | null)[] = edges.map(() => null);
  const order = edges.map((_, i) => i).sort((a, b) => Number(edges[a].secondary) - Number(edges[b].secondary));
  for (const i of order) {
    const { text, points } = edges[i];
    if (!text || points.length < 2) continue;
    const size = labelSize(text);
    const pieces = points
      .slice(0, -1)
      .map((a, k) => ({ a, b: points[k + 1], len: Math.abs(points[k + 1].x - a.x) + Math.abs(points[k + 1].y - a.y) }))
      .sort((p, q) => q.len - p.len);
    let best: Box | null = null;
    search: for (const { a, b } of pieces) {
      for (const t of [0.5, 0.32, 0.68, 0.2, 0.8]) {
        const cx = a.x + (b.x - a.x) * t;
        const cy = a.y + (b.y - a.y) * t;
        const box = { x: cx - size.width / 2, y: cy - size.height / 2, ...size };
        if (boxes.some((n) => overlaps(box, n)) || placed.some((l) => overlaps(box, l, 2))) continue;
        best = box;
        break search;
      }
    }
    if (best) {
      placed.push(best);
      out[i] = best;
    }
  }
  return out;
}

/** Drops points that don't turn (ELK sometimes returns them), so rounded corners are drawn only where the line bends. */
function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const a = out[out.length - 2];
    const b = out[out.length - 1];
    if (b && Math.abs(b.x - p.x) < 0.5 && Math.abs(b.y - p.y) < 0.5) continue;
    if (a && b && ((Math.abs(a.x - b.x) < 0.5 && Math.abs(b.x - p.x) < 0.5) || (Math.abs(a.y - b.y) < 0.5 && Math.abs(b.y - p.y) < 0.5))) out[out.length - 1] = p;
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
export function layoutQuality(graph: RepoGraph, layout: RepoLayout) {
  const boxes = graph.parts.map((p) => ({ id: p.id, b: layout.parts[p.id] })).filter((x) => x.b);
  let throughBoxes = 0;
  const segments: { a: Point; b: Point; edge: number }[] = [];
  layout.edges.forEach((e, i) => {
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
  return { aspect: layout.width / Math.max(1, layout.height), throughBoxes, crossings };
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
  return x > Math.min(h.a.x, h.b.x) + 0.5 && x < Math.max(h.a.x, h.b.x) - 0.5 && y > Math.min(v.a.y, v.b.y) + 0.5 && y < Math.max(v.a.y, v.b.y) - 0.5;
}

export { LAYERS };
