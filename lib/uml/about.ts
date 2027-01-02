import type { DesignSpec, Interaction } from "@/lib/schemas";
import { listNames } from "@/lib/words";
import { drawableFlows } from "./fromSpec";
import type { DiagramType } from "./types";

/**
 * "About this diagram": what one diagram shows for this design, naming its own parts. The design call writes it; when
 * that is missing or names something the design doesn't have, the sentences below are made from the design itself.
 */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

function names(spec: DesignSpec): string[] {
  return [
    ...spec.actors.map((x) => x.name),
    ...spec.externalSystems.map((x) => x.name),
    ...spec.components.flatMap((x) => [x.name, ...x.provides]),
    ...spec.dataStores.map((x) => x.name),
    ...spec.dataEntities.map((x) => x.name),
    ...spec.stateMachines.flatMap((x) => [x.entity, ...x.states]),
    ...spec.deployment.map((x) => x.node),
    ...spec.interactions.map((x) => x.name),
  ];
}

/** Part names written in the design's style, such as RideService. */
const PART = /\b[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+\b/g;

/** The note the design call wrote for this diagram, or null when there is none or it doesn't match the design. */
export function noteFor(type: DiagramType, spec: DesignSpec): string | null {
  const text = spec.diagramNotes?.find((n) => norm(n.diagram) === norm(type))?.text.replace(/\s+/g, " ").trim();
  if (!text || text.length < 20 || text.length > 400) return null;
  const known = names(spec).map(norm).filter(Boolean);
  // A later fix can rename or drop a part; a note that still mentions it would be wrong.
  if ((text.match(PART) ?? []).some((p) => !known.includes(norm(p)))) return null;
  const plain = norm(text);
  return known.some((k) => plain.includes(k)) ? text : null;
}

export function aboutDiagram(type: DiagramType, spec: DesignSpec): string {
  return noteFor(type, spec) ?? written(type, spec);
}

const lower = (s: string) => s.replace(/^[A-Z](?=[a-z\s])/, (c) => c.toLowerCase());
const sentence = (s: string) => s.replace(/^./, (c) => c.toUpperCase()).replace(/[.\s]*$/, ".");
const quoted = (s: string) => `“${s.trim()}”`;

/** The main flow in a sentence or two: who starts it, how it ends, and what happens when it goes wrong. */
function flowText(flow: Interaction | undefined, spec: DesignSpec): string {
  if (!flow) return sentence(spec.summary);
  const first = flow.steps[0];
  const last = flow.steps.at(-1)!;
  const alt = flow.alternatives?.[0];
  const end = flow.outcome ? `ends when ${lower(flow.outcome).replace(/[.\s]*$/, "")}` : `ends with ${last.from}: ${last.message}`;
  return [
    `${quoted(flow.name)} starts with ${first.from}: ${first.message}. It ${end}.`,
    alt ? `If ${lower(alt.condition)}: ${lower(alt.outcome).replace(/[.\s]*$/, "")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function componentText(spec: DesignSpec): string {
  const uis = new Set(spec.components.filter((c) => c.kind === "ui").map((c) => norm(c.name)));
  const steps = spec.interactions.flatMap((i) => [...i.steps, ...(i.alternatives ?? []).flatMap((a) => a.steps)]);
  // The part most flows go through, and what it talks to.
  const parts = spec.components.filter((c) => !uis.has(norm(c.name)));
  const talks = (name: string) => steps.filter((s) => norm(s.from) === norm(name) || norm(s.to) === norm(name)).length;
  const hub = [...parts].sort((a, b) => talks(b.name) - talks(a.name))[0] ?? spec.components[0];
  if (!hub) return sentence(spec.summary);
  const targets = new Set(steps.filter((s) => norm(s.from) === norm(hub.name)).map((s) => norm(s.to)));
  const used = (xs: { name: string }[]) => xs.filter((x) => targets.has(norm(x.name)) && norm(x.name) !== norm(hub.name)).map((x) => x.name);
  const stores = used(spec.dataStores);
  const others = [...used(parts), ...used(spec.externalSystems)];
  const outside = spec.externalSystems.map((x) => x.name).filter((n) => !others.includes(n));
  return [
    `${hub.name} is the busiest part${others.length ? `: it works with ${listNames(others)}` : ""}${stores.length ? `${others.length ? " and" : ": it"} reads or writes ${listNames(stores)}` : ""}.`,
    outside.length ? `Outside the system: ${listNames(outside)}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function written(type: DiagramType, spec: DesignSpec): string {
  const main = drawableFlows(spec)[0];
  const machine = spec.stateMachines[0];
  switch (type) {
    case "component":
    case "composite-structure":
      return componentText(spec);
    case "sequence":
    case "communication":
    case "activity":
      return flowText(main, spec);
    case "interaction-overview":
      return `${spec.title} has ${spec.interactions.length === 1 ? "one flow" : `${spec.interactions.length} flows`}: ${listNames(spec.interactions.map((i) => quoted(i.name)))}.`;
    case "usecase":
      return `${listNames(spec.actors.map((a) => a.name)) || "People"} can: ${listNames(spec.goals.map((g) => lower(g.description).replace(/[.\s]*$/, "")))}.`;
    case "class":
    case "object": {
      const e = [...spec.dataEntities].sort((a, b) => b.relations.length - a.relations.length)[0];
      if (!e) return sentence(spec.summary);
      const links = [...new Set(e.relations.map((r) => r.target))].filter((t) => t !== e.name);
      return `${spec.title} keeps ${listNames(spec.dataEntities.map((x) => x.name))}.${links.length ? ` ${e.name} is linked to ${listNames(links)}.` : ""}`;
    }
    case "state":
    case "timing": {
      const states = (machine?.states ?? []).filter((s) => s !== "[*]");
      if (!machine || states.length < 2) return sentence(spec.summary);
      return `${/^[aeiou]/i.test(machine.entity) ? "An" : "A"} ${machine.entity} goes from ${states[0]} to ${states.at(-1)}${states.length > 2 ? `, through ${listNames(states.slice(1, -1))}` : ""}.`;
    }
    case "deployment":
      return spec.deployment.length ? `${spec.deployment.map((d) => `${d.node} runs ${listNames(d.hosts, 2)}`).slice(0, 3).join(". ")}.` : sentence(spec.summary);
    case "package":
      return `The parts of ${spec.title}, grouped by what they do: ${listNames(spec.components.map((c) => c.name), 4)}.`;
    case "profile":
      return `The labels used on the parts of ${spec.title}: ${listNames([...new Set(spec.components.map((c) => c.kind))])}.`;
    default:
      return sentence(spec.summary);
  }
}
