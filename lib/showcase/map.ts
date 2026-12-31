import { type DiagramNode, diagramShapes } from "@/lib/repo/draw";
import { cssColours, diagramSvgBody } from "@/lib/repo/export";
import type { Layer, RepoGraph, RepoLayout } from "@/lib/repo/graph";
import { type Flow, citedParts, stepEvidence } from "@/lib/repo/guide";
import { ANSWER } from "./answer";
import data from "./requests.json";

/** The homepage's map: a saved, real analysis of psf/requests, refreshed by scripts/showcase.ts. */
const graph = data.graph as unknown as RepoGraph;
const layout = data.layout as unknown as RepoLayout;
const flow = data.flow as unknown as Flow;
const shapes = diagramShapes(graph, layout);

export const MAP = { sha: data.sha, width: Math.ceil(shapes.width), height: Math.ceil(shapes.height), flow: flow.title, parts: graph.parts.length };

export type Box = { x: number; y: number; width: number; height: number };
export type Step = { part: string; label: string; file: string | null; layer: Layer; action: string; evidence: string; box: Box; actor: boolean };
export type Leg = { d: string; label: { x: number; y: number; width: number; height: number; text: string } | null };

const node = (id: string): DiagramNode => shapes.nodes.find((n) => n.id === id)!;
const boxOf = ({ x, y, width, height }: Box): Box => ({ x, y, width, height });

export const STEPS: Step[] = flow.steps.map((s, i) => {
  const n = node(s.part);
  return { part: s.part, label: n.label, file: s.file ?? null, layer: n.layer, action: s.action, evidence: stepEvidence(graph, flow, i), box: boxOf(n), actor: n.shape === "actor" };
});

/** The arrow into each step after the first. */
export const LEGS: Leg[] = flow.steps.slice(1).map((s, i) => {
  const from = flow.steps[i].part;
  const e = shapes.edges.find((x) => x.from === from && x.to === s.part) ?? shapes.edges.find((x) => x.from === s.part && x.to === from);
  return { d: e?.d ?? "", label: e?.label ? { ...e.label, text: e.label.text } : null };
});

/** The same map with its flow lit, for the link preview. */
export const ROUTE_CARD = { graph, layout, route: { boxes: STEPS.map((x) => ({ ...x.box, round: x.actor })), lines: LEGS.map((l) => l.d) } };

const layer = (only: "areas" | "lines" | "boxes") => diagramSvgBody(shapes, cssColours, { idPrefix: "sm", only });
/** The map's markup by layer, every label escaped by diagramSvgBody. */
export const LAYERS = { areas: layer("areas"), lines: layer("lines"), boxes: layer("boxes") };

/** The parts the example answer cites, lit in the Ask section. */
export const CITED = citedParts(graph, ANSWER.paths).map((id) => ({ label: node(id).label, box: boxOf(node(id)) }));

/** One arrow that was read from the code and one that was inferred, each with its two parts. */
export function arrowExample(source: "code" | "inferred") {
  const steps = flow.steps.map((s) => s.part);
  const onRoute = graph.edges.filter((e) => steps.includes(e.from) && steps.includes(e.to) && !e.secondary && (e.source === "code") === (source === "code"));
  // An arrow between two parts of the repository says more than one from a person.
  const e = onRoute.find((x) => [x.from, x.to].every((id) => node(id).shape === "part")) ?? onRoute[0];
  const [a, b] = [node(e.from), node(e.to)];
  const x = Math.min(a.x, b.x) - 24;
  const y = Math.min(a.y, b.y) - 24;
  return {
    from: a.label,
    to: b.label,
    file: e.evidence?.file ?? null,
    target: e.evidence && "target" in e.evidence ? (e.evidence.target ?? null) : null,
    view: { x, y, width: Math.max(a.x + a.width, b.x + b.width) + 24 - x, height: Math.max(a.y + a.height, b.y + b.height) + 24 - y },
  };
}
