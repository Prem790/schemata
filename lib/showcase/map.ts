import { type DiagramNode, diagramShapes } from "@/lib/repo/draw";
import { cssColours, diagramSvgBody } from "@/lib/repo/export";
import type { Layer, RepoGraph, RepoLayout } from "@/lib/repo/graph";
import { type Flow, citedParts, stepEvidence } from "@/lib/repo/guide";
import { ANSWER } from "./answer";
import data from "./requests.json";

type Data = { sha: string; graph: RepoGraph; layout: RepoLayout; flow: Flow };
export type Box = { x: number; y: number; width: number; height: number };
export type Step = { part: string; label: string; file: string | null; layer: Layer; action: string; evidence: string; box: Box; actor: boolean };
export type Leg = { d: string; label: { x: number; y: number; width: number; height: number; text: string } | null };

export type ArrowExample = { from: string; to: string; file: string | null; target: string | null; view: Box };
export type Showcase = ReturnType<typeof build>;

/**
 * The shapes (width / height) the arrow examples' frame takes between a small phone and a wide screen: `.arrow-crop` in
 * app/launch.css has a fixed height and a width that follows the page.
 */
export const ARROW_FRAME = { narrowest: 1, widest: 2.4 };

/**
 * The view around some boxes, with room added until all of them stay visible in every frame above. MapCrop fills its
 * frame ("slice"), so a view wider than the frame loses its sides, and a taller one its top and bottom.
 */
function framed(boxes: Box[], margin = 24): Box {
  const left = Math.min(...boxes.map((b) => b.x)) - margin;
  const top = Math.min(...boxes.map((b) => b.y)) - margin;
  const w = Math.max(...boxes.map((b) => b.x + b.width)) + margin - left;
  const h = Math.max(...boxes.map((b) => b.y + b.height)) + margin - top;
  const width = Math.max(w, h * ARROW_FRAME.widest);
  const height = Math.max(h, w / ARROW_FRAME.narrowest);
  return { x: left - (width - w) / 2, y: top - (height - h) / 2, width, height };
}

function build({ sha, graph, layout, flow }: Data) {
  const shapes = diagramShapes(graph, layout);
  const node = (id: string): DiagramNode => shapes.nodes.find((n) => n.id === id)!;
  const boxOf = ({ x, y, width, height }: Box): Box => ({ x, y, width, height });

  const steps: Step[] = flow.steps.map((s, i) => {
    const n = node(s.part);
    return { part: s.part, label: n.label, file: s.file ?? null, layer: n.layer, action: s.action, evidence: stepEvidence(graph, flow, i), box: boxOf(n), actor: n.shape === "actor" };
  });
  /** The arrow into each step after the first. */
  const legs: Leg[] = flow.steps.slice(1).map((s, i) => {
    const from = flow.steps[i].part;
    const e = shapes.edges.find((x) => x.from === from && x.to === s.part) ?? shapes.edges.find((x) => x.from === s.part && x.to === from);
    return { d: e?.d ?? "", label: e?.label ? { ...e.label, text: e.label.text } : null };
  });

  const layer = (only: "areas" | "lines" | "boxes") => diagramSvgBody(shapes, cssColours, { idPrefix: "sm", only });
  const route = flow.steps.map((s) => s.part);
  const arrow = (source: "code" | "inferred"): ArrowExample => {
    const onRoute = graph.edges.filter((e) => route.includes(e.from) && route.includes(e.to) && !e.secondary && (e.source === "code") === (source === "code"));
    // An arrow between two parts of the repository says more than one from a person.
    const e = onRoute.find((x) => [x.from, x.to].every((id) => node(id).shape === "part")) ?? onRoute[0];
    const [a, b] = [node(e.from), node(e.to)];
    const label = shapes.edges.find((x) => x.from === e.from && x.to === e.to)?.label;
    return {
      from: a.label,
      to: b.label,
      file: e.evidence?.file ?? null,
      target: e.evidence && "target" in e.evidence ? (e.evidence.target ?? null) : null,
      view: framed(label ? [a, b, label] : [a, b]),
    };
  };

  return {
    map: { sha, width: Math.ceil(shapes.width), height: Math.ceil(shapes.height), flow: flow.title, parts: graph.parts.length },
    steps,
    legs,
    /** The map's markup by layer, every label escaped by diagramSvgBody. */
    layers: { areas: layer("areas"), lines: layer("lines"), boxes: layer("boxes") },
    /** The parts the example answer cites, lit in the Ask section. */
    cited: citedParts(graph, ANSWER.paths).map((id) => ({ label: node(id).label, box: boxOf(node(id)) })),
    /** One arrow that was read from the code and one that was inferred, each with its two parts. */
    solid: arrow("code"),
    dotted: arrow("inferred"),
    /** The same map with its flow lit, for the link preview. */
    card: { graph, layout, route: { boxes: steps.map((x) => ({ ...x.box, round: x.actor })), lines: legs.map((l) => l.d) } },
  };
}

/**
 * Everything the homepage draws from one map and one of its flows. Null when the map lacks something the page points at:
 * a flow of four steps with an arrow into each, an arrow of both kinds, and the file the example answer cites.
 */
export function makeShowcase(data: Data): Showcase | null {
  try {
    const s = build(data);
    return s.steps.length >= 4 && s.legs.every((l) => l.d.startsWith("M")) && s.cited.length > 0 && s.solid.file && !s.dotted.file ? s : null;
  } catch {
    return null;
  }
}

/** A saved, real analysis of psf/requests, refreshed by scripts/showcase.ts. Used when the live one can't be. */
export const BUILT_IN = makeShowcase(data as unknown as Data)!;
