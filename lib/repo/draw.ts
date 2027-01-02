import { type Layer, type Point, type RepoGraph, type RepoLayout, partBox } from "./graph";
import { type IconKind, actorIcon } from "./icons";
import { TITLE_FONT, placeTitle, titlePlate } from "./layoutGeometry";
import { cardText } from "./layoutText";
export { TITLE_FONT };
import { layerForKind } from "./palette";

/**
 * Everything needed to draw a repository diagram, worked out once from the graph and the stored layout and shared by
 * the server SVG, the downloadable SVG, the link-preview image and the interactive canvas, so they all look the same.
 */

export type DiagramNode = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  /** The name as drawn: one line, or two when it is long. */
  lines: string[];
  /** The main file's name, shown under the label (empty for actors and outside services). */
  sub: string;
  /** Which layer's colours it takes (lib/repo/palette.ts). */
  layer: Layer;
  shape: "actor" | "external" | "part";
  /** The small kind icon before the label. */
  icon: IconKind;
  /** The file-count badge ("12 files") and its width, for parts with files. */
  badge: { text: string; title: string; width: number } | null;
  description: string;
};
export type DiagramEdge = {
  primary: boolean;
  index: number;
  from: string;
  to: string;
  /** SVG path with rounded corners. */
  d: string;
  /** Inferred by AI (dashed) rather than found in the imports (solid). */
  dashed: boolean;
  /** Shown only when one of its ends is hovered or selected. */
  secondary: boolean;
  label: { x: number; y: number; width: number; height: number; text: string; /** The group area it sits on, if any (its plate takes that colour). */ on: Layer | null } | null;
};
export type DiagramBand = {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  layer: Layer;
  /** Where its title plate goes (a spot along the top that no arrow crosses, when there is one). */
  title: { x: number; y: number; width: number; height: number; text: string };
};
export type DiagramShapes = { width: number; height: number; bands: DiagramBand[]; nodes: DiagramNode[]; edges: DiagramEdge[] };

export function diagramShapes(graph: RepoGraph, layout: RepoLayout): DiagramShapes {
  const groupById = new Map(graph.groups.map((g) => [g.id, g]));
  const layerOf = (groupId: string): Layer => {
    const g = groupById.get(groupId);
    return g?.layer ?? layerForKind(g?.kind ?? "other");
  };
  const actorGroup = (id: string) => groupById.get(id)?.layer === "actor" || id === "actors";

  // Keep the semantic layer for icons, vary repeated bands by proximity in the saved layout.
  const tones = new Map<string, Layer>();
  const available: Layer[] = ["entry", "core", "engine", "data", "external"];
  for (const g of graph.groups) {
    const b = layout.groups[g.id];
    if (!b || actorGroup(g.id)) continue;
    const base = layerOf(g.id);
    const scores = available.map((tone) => {
      let cost = tone === base ? 0 : 0.25;
      for (const [id, other] of tones) {
        if (tone !== other) continue;
        const a = layout.groups[id];
        const dx = Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width);
        const dy = Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height);
        cost += 300 / (100 + Math.hypot(dx, dy));
      }
      return { tone, cost };
    });
    tones.set(g.id, scores.sort((a,b) => a.cost - b.cost)[0].tone);
  }
  const bands: DiagramBand[] = [];
  for (const g of graph.groups) {
    const b = layout.groups[g.id];
    // Layout v2 never has an area for actors; older layouts drew one, kept for them.
    if (!b || (layout.v === 2 && actorGroup(g.id))) continue;
    bands.push({ id: g.id, ...b, label: g.label, layer: tones.get(g.id) ?? layerOf(g.id), title: titlePlate(g.label, b) });
  }

  const nodes: DiagramNode[] = [];
  for (const p of graph.parts) {
    const b = partBox(layout, p);
    if (!b) continue;
    const actor = p.kind === "actor" || actorGroup(p.group);
    const layer: Layer = actor ? "actor" : p.kind === "external" ? "external" : layerOf(p.group);
    nodes.push({
      id: p.id,
      ...b,
      ...cardText(p, b.width, actor),
      layer: tones.get(p.group) ?? layer,
      shape: actor ? "actor" : p.kind === "external" ? "external" : "part",
      icon: actor ? actorIcon(p.label, p.actorKind) : layer === "actor" ? "core" : layer,
      description: p.description,
    });
  }

  const edges: DiagramEdge[] = [];
  layout.edges.forEach((e, index) => {
    if (e.points.length < 2) return;
    const g = graph.edges.find((x) => x.from === e.from && x.to === e.to);
    const text = g?.label ?? "";
    let box: { x: number; y: number; width: number; height: number } | null = null;
    if (text && e.label) box = e.label;
    else if (text && e.label === undefined) {
      // The oldest layouts have no label boxes (null means there was no clear spot, so nothing is drawn): put it on the
      // middle of the longest straight piece, inside the map.
      const m = longestMid(e.points);
      const width = text.length * 6.2 + 12;
      const keep = (at: number, size: number, room: number) => Math.max(0, Math.min(at - size / 2, room - size));
      box = { x: keep(m.x, width, layout.width), y: keep(m.y, 18, layout.height), width, height: 18 };
    }
    const cx = box ? box.x + box.width / 2 : 0;
    const cy = box ? box.y + box.height / 2 : 0;
    const under = box ? bands.find((b) => cx >= b.x && cx <= b.x + b.width && cy >= b.y && cy <= b.y + b.height) : undefined;
    const label: DiagramEdge["label"] = box ? { ...box, text, on: under?.layer ?? null } : null;
    edges.push({ primary: !!g?.primary, index, from: e.from, to: e.to, d: roundedPath(e.points), dashed: g?.source === "inferred", secondary: !!g?.secondary, label });
  });

  // Titles: the top-left corner, or the nearest spot along the top that no arrow or label crosses.
  const lines = edges.map((e) => ({ points: layout.edges[e.index].points, secondary: e.secondary }));
  const labels = edges.flatMap((e) => (e.label && !e.secondary ? [e.label] : []));
  for (const band of bands) band.title.x = placeTitle(band.label, band, lines, labels).x;

  return { width: layout.width, height: layout.height, bands, nodes, edges };
}

function longestMid(points: Point[]): Point {
  let best = { len: -1, mid: points[0] };
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if (len > best.len) best = { len, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  }
  return best.mid;
}

/** An orthogonal route as an SVG path whose corners are rounded (radius r, smaller on short pieces). */
export function roundedPath(points: Point[], r = 8): string {
  if (points.length < 2) return "";
  const f = (n: number) => Math.round(n * 10) / 10;
  let d = `M${f(points[0].x)},${f(points[0].y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i - 1];
    const c = points[i];
    const n = points[i + 1];
    const inLen = Math.hypot(c.x - p.x, c.y - p.y);
    const outLen = Math.hypot(n.x - c.x, n.y - c.y);
    const k = Math.min(r, inLen / 2, outLen / 2);
    if (k < 0.5) {
      d += ` L${f(c.x)},${f(c.y)}`;
      continue;
    }
    const a = { x: c.x - ((c.x - p.x) / inLen) * k, y: c.y - ((c.y - p.y) / inLen) * k };
    const b = { x: c.x + ((n.x - c.x) / outLen) * k, y: c.y + ((n.y - c.y) / outLen) * k };
    d += ` L${f(a.x)},${f(a.y)} Q${f(c.x)},${f(c.y)} ${f(b.x)},${f(b.y)}`;
  }
  const last = points[points.length - 1];
  return `${d} L${f(last.x)},${f(last.y)}`;
}
