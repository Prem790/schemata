import type { DiagramType } from "@/lib/uml/types";
import { type GEdge, type GNode, type Graph, parseStructure } from "./puml";

/**
 * Editable draw.io (diagrams.net) files for the box-and-arrow diagrams: every part is a real shape and every
 * dependency a connector, laid out top-down, so the user can keep editing. Built from the PlantUML that was drawn.
 */
export const DRAWIO_TYPES: DiagramType[] = ["component", "deployment", "package", "class"];

export function toDrawio(type: DiagramType, plantuml: string): string | null {
  if (!DRAWIO_TYPES.includes(type)) return null;
  const g = parseStructure(plantuml);
  if (!g || !g.nodes.length) return null;
  if (type === "class" && g.nodes.some((n) => n.shape !== "class" && n.shape !== "enum")) return null;
  return mxfile(g, layout(g));
}

// ---------------------------------------------------------------- sizes and styles

type Box = { x: number; y: number; w: number; h: number };

const PAD = 24; // inside a container
const GAP_X = 80;
const GAP_Y = 70;
const HEADER = 34; // container title band

function size(n: GNode): { w: number; h: number } {
  const chars = Math.max(n.label.length, n.stereotype ? n.stereotype.length + 4 : 0);
  switch (n.shape) {
    case "actor":
      return { w: 40, h: 70 };
    case "interface":
      return { w: 22, h: 22 };
    case "class":
    case "enum": {
      const longest = Math.max(n.label.length + 4, ...(n.members ?? []).map((m) => m.length));
      return { w: Math.max(160, longest * 7.5 + 24), h: 40 + Math.max(1, n.members?.length ?? 0) * 20 };
    }
    case "database":
    case "queue":
    case "storage":
      return { w: Math.max(120, chars * 7.5 + 24), h: 80 };
    case "cloud":
      return { w: Math.max(140, chars * 8 + 40), h: 80 };
    default:
      return { w: Math.max(150, chars * 7.5 + 50), h: 60 };
  }
}

const STYLE: Record<GNode["shape"], string> = {
  actor: "shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;",
  component: "shape=component;align=left;spacingLeft=36;whiteSpace=wrap;html=1;",
  interface: "shape=ellipse;perimeter=ellipsePerimeter;html=1;verticalLabelPosition=bottom;verticalAlign=top;labelBackgroundColor=#ffffff;",
  database: "shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=12;",
  queue: "shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=12;direction=south;",
  storage: "shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=12;",
  cloud: "ellipse;shape=cloud;whiteSpace=wrap;html=1;",
  artifact: "shape=note;size=14;whiteSpace=wrap;html=1;",
  node: "shape=cube;size=10;whiteSpace=wrap;html=1;verticalAlign=top;align=left;spacingLeft=14;spacingTop=8;fontStyle=1;container=1;collapsible=0;",
  package:
    "shape=folder;tabWidth=110;tabHeight=22;tabPosition=left;whiteSpace=wrap;html=1;verticalAlign=top;align=left;spacingLeft=10;spacingTop=24;fontStyle=1;container=1;collapsible=0;",
  class: "rounded=0;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacingLeft=8;",
  enum: "rounded=0;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacingLeft=8;fillColor=#f5f5f5;",
  state: "rounded=1;whiteSpace=wrap;html=1;",
  start: "shape=ellipse;perimeter=ellipsePerimeter;fillColor=#000000;",
  end: "shape=doubleEllipse;perimeter=ellipsePerimeter;fillColor=#000000;",
};

// ---------------------------------------------------------------- layout

/**
 * Top-down layers: a part sits one row below everything that points at it (longest path, cycles ignored), so
 * dependencies mostly flow downwards. Containers lay out their own children the same way and grow to fit.
 */
function layout(g: Graph): Map<string, Box> {
  const boxes = new Map<string, Box>();
  const children = (parent?: string) => g.nodes.filter((n) => n.parent === parent);
  const hasKids = (n: GNode) => g.nodes.some((c) => c.parent === n.id);
  // Ancestors at a given level, so a link between parts in two containers orders the containers.
  const lift = (nodeId: string, level?: string): string | undefined => {
    let n = g.nodes.find((x) => x.id === nodeId);
    while (n && n.parent !== level) n = g.nodes.find((x) => x.id === n!.parent);
    return n?.id;
  };

  const place = (parent?: string): { w: number; h: number } => {
    const kids = children(parent);
    const sizes = new Map(kids.map((k) => [k.id, hasKids(k) ? place(k.id) : size(k)]));
    const ids = new Set(kids.map((k) => k.id));
    // A provider–interface line has no direction; ranking it interface-first puts the circle above its provider,
    // between the provider and the parts that use it.
    const isIface = (i: string) => g.nodes.find((x) => x.id === i)?.shape === "interface";
    const links = g.edges
      .map((e) => (!e.arrow && isIface(e.to) ? [e.to, e.from] : [e.from, e.to]))
      .map(([a, b]) => [lift(a, parent), lift(b, parent)] as const)
      .filter(([a, b]) => a && b && a !== b && ids.has(a) && ids.has(b)) as [string, string][];
    const rank = ranks(kids.map((k) => k.id), links);
    const rows = Object.values(
      kids.reduce<Record<number, string[]>>((acc, k) => ((acc[rank.get(k.id)!] ??= []).push(k.id), acc), {}),
    );
    const rowWidth = (row: string[]) => row.reduce((w, r) => w + sizes.get(r)!.w, 0) + GAP_X * (row.length - 1);
    const width = Math.max(0, ...rows.map(rowWidth));
    const left = parent ? PAD : 0;
    let y = parent ? HEADER + PAD : 0;
    for (const [n, row] of rows.entries()) {
      // Below the first row, order boxes by where the boxes pointing at them sit (fewer crossing lines).
      if (n > 0) {
        const centre = (r: string) => {
          const xs = links.filter(([, b]) => b === r).map(([a]) => boxes.get(a)).filter(Boolean).map((b) => b!.x + b!.w / 2);
          return xs.length ? xs.reduce((s, v) => s + v, 0) / xs.length : Number.POSITIVE_INFINITY;
        };
        row.sort((a, b) => centre(a) - centre(b));
      }
      // Each row is centred in the widest one.
      let x = left + (width - rowWidth(row)) / 2;
      const h = Math.max(...row.map((r) => sizes.get(r)!.h));
      for (const r of row) {
        const s = sizes.get(r)!;
        boxes.set(r, { x, y: y + (h - s.h) / 2, w: s.w, h: s.h });
        x += s.w + GAP_X;
      }
      y += h + GAP_Y;
    }
    const inner = { w: width, h: y - GAP_Y };
    return parent ? { w: Math.max(inner.w + PAD, 220), h: Math.max(inner.h + PAD, 120) } : inner;
  };
  place(undefined);
  return boxes;
}

/** Layer of each node: one below its deepest predecessor; links that would close a cycle are ignored. */
function ranks(ids: string[], links: [string, string][]): Map<string, number> {
  const preds = new Map(ids.map((i) => [i, [] as string[]]));
  for (const [a, b] of links) preds.get(b)!.push(a);
  const rank = new Map<string, number>();
  const visiting = new Set<string>();
  const visit = (n: string): number => {
    if (rank.has(n)) return rank.get(n)!;
    if (visiting.has(n)) return -1; // cycle: this link doesn't push the node down
    visiting.add(n);
    const r = Math.max(-1, ...preds.get(n)!.map(visit)) + 1;
    visiting.delete(n);
    rank.set(n, r);
    return r;
  };
  ids.forEach(visit);
  return rank;
}

// ---------------------------------------------------------------- XML

/** XML attribute escaping. */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Cell values are HTML (html=1): text is escaped for HTML here, and the whole value for XML when written out. */
const html = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function value(n: GNode): string {
  const st = n.stereotype && n.stereotype !== "layer" ? `«${n.stereotype}»` : "";
  if (n.shape === "class" || n.shape === "enum") {
    const head = n.shape === "enum" ? `«enumeration»<br><b>${html(n.label)}</b>` : `<b>${html(n.label)}</b>`;
    return `<div style="text-align:center">${head}</div><hr>${(n.members ?? []).map(html).join("<br>")}`;
  }
  if (n.shape === "start" || n.shape === "end") return "";
  return st ? `${html(st)}<br>${html(n.label)}` : html(n.label);
}

/**
 * Where a connector leaves and enters its boxes: bottom to top when the target is in a lower row (the usual case in
 * this top-down layout), top to bottom when it is higher, side to side within a row. Lines then run between rows
 * instead of across the boxes of a row.
 */
function ports(a: Box, b: Box): string {
  if (b.y >= a.y + a.h) return "exitX=0.5;exitY=1;exitDx=0;exitDy=0;entryX=0.5;entryY=0;entryDx=0;entryDy=0;";
  if (a.y >= b.y + b.h) return "exitX=0.5;exitY=0;exitDx=0;exitDy=0;entryX=0.5;entryY=1;entryDx=0;entryDy=0;";
  return b.x >= a.x
    ? "exitX=1;exitY=0.5;exitDx=0;exitDy=0;entryX=0;entryY=0.5;entryDx=0;entryDy=0;"
    : "exitX=0;exitY=0.5;exitDx=0;exitDy=0;entryX=1;entryY=0.5;entryDx=0;entryDy=0;";
}

function edgeStyle(e: GEdge, from: Box, to: Box): string {
  return [
    "edgeStyle=orthogonalEdgeStyle;rounded=0;orthogonalLoop=1;jettySize=auto;html=1;labelBackgroundColor=#ffffff;",
    ports(from, to),
    e.dashed ? "dashed=1;" : "",
    e.arrow ? "endArrow=open;endFill=0;" : "endArrow=none;",
  ].join("");
}

function mxfile(g: Graph, boxes: Map<string, Box>): string {
  const cid = (nodeId: string) => `n_${nodeId.replace(/[^A-Za-z0-9_]/g, "_")}`;
  const cells: string[] = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>'];
  // Boxes inside a container are positioned relative to it; connectors need page positions.
  const absolute = (nodeId: string): Box => {
    const n = g.nodes.find((x) => x.id === nodeId)!;
    const b = boxes.get(nodeId)!;
    if (!n.parent) return b;
    const p = absolute(n.parent);
    return { ...b, x: b.x + p.x, y: b.y + p.y };
  };
  // Parents before children, as draw.io expects.
  const depth = (n: GNode): number => (n.parent ? 1 + depth(g.nodes.find((x) => x.id === n.parent)!) : 0);
  for (const n of [...g.nodes].sort((a, b) => depth(a) - depth(b))) {
    const b = boxes.get(n.id)!;
    const parent = n.parent ? cid(n.parent) : "1";
    cells.push(
      `<mxCell id="${cid(n.id)}" value="${esc(value(n))}" style="${STYLE[n.shape]}" vertex="1" parent="${parent}">` +
        `<mxGeometry x="${Math.round(b.x)}" y="${Math.round(b.y)}" width="${Math.round(b.w)}" height="${Math.round(b.h)}" as="geometry"/></mxCell>`,
    );
  }
  g.edges.forEach((e, k) => {
    const eid = `e${k + 1}`;
    cells.push(
      `<mxCell id="${eid}" value="${e.label ? esc(html(e.label)) : ""}" style="${edgeStyle(e, absolute(e.from), absolute(e.to))}" edge="1" parent="1" source="${cid(e.from)}" target="${cid(e.to)}">` +
        `<mxGeometry relative="1" as="geometry"/></mxCell>`,
    );
    // Multiplicities sit at each end of the line.
    for (const [text, x, align] of [
      [e.fromLabel, -1, "left"],
      [e.toLabel, 1, "right"],
    ] as const) {
      if (!text) continue;
      cells.push(
        `<mxCell id="${eid}_${x < 0 ? "s" : "t"}" value="${esc(html(text))}" style="edgeLabel;resizable=0;html=1;align=${align};verticalAlign=bottom;labelBackgroundColor=#ffffff;" vertex="1" connectable="0" parent="${eid}">` +
          `<mxGeometry x="${x}" relative="1" as="geometry"><mxPoint as="offset"/></mxGeometry></mxCell>`,
      );
    }
  });
  const name = esc(g.title || "Diagram");
  return (
    `<mxfile host="Schemata" type="device">\n<diagram id="schemata" name="${name}">\n` +
    `<mxGraphModel grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" shadow="0">\n` +
    `<root>\n${cells.join("\n")}\n</root>\n</mxGraphModel>\n</diagram>\n</mxfile>\n`
  );
}
