import type { DesignSpec } from "@/lib/schemas";
import { DIAGRAM_LABELS, DIAGRAM_TYPES, type DiagramType } from "@/lib/uml/types";

/**
 * Updating an existing design (assignment case 2).
 * The LLM edits the previous spec; this module works out, deterministically, what changed and which
 * diagrams need redrawing. Diagrams whose part of the spec didn't change are reused as they are.
 */

/** What the previous version left behind, used as the starting point for an update. */
export type ParentContext = {
  versionId: string;
  versionNo: number;
  /** Design line within the chat: a new, unrelated system in the same chat starts a new line. */
  lineNo: number;
  /** Original request plus every earlier change, so checks and prompts see the whole story. */
  effectivePrompt: string;
  spec: DesignSpec;
  diagrams: {
    id: string;
    type: DiagramType;
    status: "ok" | "repaired" | "failed";
    plantuml: string | null;
    svg: string | null;
    required: string[];
    missing: string[];
    issues: string[];
    /** For a diagram that was itself reused: the original it came from. */
    mode?: "new" | "updated" | "reused";
    sourceDiagramId?: string | null;
    explanation?: string | null;
  }[];
};

/** The longest request history sent to the model. A chat can go on; its history stops growing here. */
export const MAX_HISTORY_CHARS = 32_000;
const CHANGE = "\n\nRequested change: ";
const LEFT_OUT = "\n\n(Earlier changes are left out here. They are already part of the design.)";

/**
 * The full request history for prompts: original prompt, then each change in order. When it gets too long, the oldest
 * changes are dropped; the design itself, which every prompt also carries, already contains them.
 */
export function appendChange(effectivePrompt: string, change: string): string {
  const [original, ...changes] = effectivePrompt.trim().replace(LEFT_OUT, "").split(CHANGE);
  const all = [...changes, change.trim()];
  const start = original.slice(0, MAX_HISTORY_CHARS / 2);
  let room = MAX_HISTORY_CHARS - start.length;
  let keep = all.length - 1;
  room -= all[keep].length + CHANGE.length;
  while (keep > 0 && room >= all[keep - 1].length + CHANGE.length) room -= all[--keep].length + CHANGE.length;
  const dropped = keep > 0 || effectivePrompt.includes(LEFT_OUT);
  return `${start}${dropped ? LEFT_OUT : ""}${all.slice(keep).map((c) => CHANGE + c).join("")}`;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
/** JSON with object keys sorted, so key order never matters (Postgres jsonb reorders keys). */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** Human-readable list of differences between two specs, e.g. "+ component NotificationService". */
export function diffSpecs(before: DesignSpec, after: DesignSpec): string[] {
  const out: string[] = [];
  const named = <T>(label: string, a: T[], b: T[], key: (x: T) => string) => {
    const A = new Map(a.map((x) => [norm(key(x)), x]));
    const B = new Map(b.map((x) => [norm(key(x)), x]));
    for (const [k, x] of B) if (!A.has(k)) out.push(`+ ${label} ${key(x)}`);
    for (const [k, x] of A) if (!B.has(k)) out.push(`− ${label} ${key(x)}`);
    for (const [k, x] of B) if (A.has(k) && !same(A.get(k), x)) out.push(`~ ${label} ${key(x)}`);
  };
  named("actor", before.actors, after.actors, (x) => x.name);
  named("component", before.components, after.components, (x) => x.name);
  named("external system", before.externalSystems, after.externalSystems, (x) => x.name);
  named("data store", before.dataStores, after.dataStores, (x) => x.name);
  named("entity", before.dataEntities, after.dataEntities, (x) => x.name);
  named("flow", before.interactions, after.interactions, (x) => x.name);
  named("state machine", before.stateMachines, after.stateMachines, (x) => x.entity);
  named("deployment node", before.deployment, after.deployment, (x) => x.node);
  named("goal", before.goals, after.goals, (x) => x.description);
  return out;
}

/** The parts of the spec each diagram type is drawn from. If its slice is unchanged, the diagram can be reused. */
export function specSlice(type: DiagramType, s: DesignSpec): unknown {
  // Only what these diagrams actually draw: names, kinds and interfaces (not descriptions or what a store holds).
  const parts = {
    actors: s.actors.map((a) => a.name),
    components: s.components.map((c) => ({ name: c.name, kind: c.kind, provides: c.provides, requires: c.requires })),
    externals: s.externalSystems.map((e) => e.name),
    stores: s.dataStores.map((d) => ({ name: d.name, kind: d.kind })),
  };
  switch (type) {
    case "component":
    case "composite-structure":
      return { ...parts, interactions: s.interactions };
    case "package":
      return { components: parts.components, interactions: s.interactions };
    case "deployment":
      return { deployment: s.deployment, stores: parts.stores, externals: parts.externals };
    case "class":
    case "object":
      return { entities: s.dataEntities };
    case "usecase":
      return { actors: parts.actors, goals: s.goals, externals: parts.externals };
    case "state":
      return { stateMachines: s.stateMachines };
    case "profile":
      return { kinds: [...new Set(s.components.map((c) => c.kind))].sort(), externals: s.externalSystems.length > 0 };
    case "sequence":
    case "communication":
    case "interaction-overview":
    case "timing":
    case "activity":
      return { ...parts, interactions: s.interactions };
  }
}

/** Diagram types the user named in their message ("fix the use case diagram", "in the sequence…"). */
export function mentionedTypes(text: string): DiagramType[] {
  const t = ` ${text.toLowerCase().replace(/[_-]/g, " ")} `;
  const words: Record<DiagramType, string[]> = {
    class: ["class diagram"],
    object: ["object diagram"],
    component: ["component diagram", "component"],
    "composite-structure": ["composite structure", "composite"],
    deployment: ["deployment"],
    package: ["package diagram"],
    usecase: ["use case", "usecase"],
    activity: ["activity", "flowchart", "swimlane"],
    state: ["state diagram", "state machine", "lifecycle"],
    sequence: ["sequence"],
    communication: ["communication diagram", "collaboration"],
    "interaction-overview": ["interaction overview"],
    timing: ["timing"],
    profile: ["profile diagram", "stereotype"],
  };
  return DIAGRAM_TYPES.filter((type) => words[type].some((w) => t.includes(` ${w}`)));
}

export type DiagramPlan =
  | { type: DiagramType; mode: "reuse"; source: ParentContext["diagrams"][number] }
  | { type: DiagramType; mode: "update"; source: ParentContext["diagrams"][number]; reason: string }
  | { type: DiagramType; mode: "new" };

/**
 * Decides, per requested type, whether to reuse the previous diagram, edit it, or draw a new one:
 * - named in the change → update (the user is asking about that diagram)
 * - its part of the spec changed → update
 * - nothing in the spec changed at all → update every diagram (the change must land somewhere)
 * - previous diagram missing or failed → new
 * - otherwise → reuse
 */
export function planDiagrams(types: DiagramType[], parent: ParentContext, spec: DesignSpec, change: string): DiagramPlan[] {
  const named = new Set(mentionedTypes(change));
  const specChanged = diffSpecs(parent.spec, spec).length > 0;
  return types.map((type) => {
    const source = parent.diagrams.find((d) => d.type === type && d.status !== "failed" && d.plantuml && d.svg);
    if (!source) return { type, mode: "new" };
    if (named.has(type)) return { type, mode: "update", source, reason: `you asked about the ${DIAGRAM_LABELS[type].toLowerCase()} diagram` };
    if (!specChanged) return { type, mode: "update", source, reason: "the change doesn't alter the design, so it's applied to the diagram" };
    if (!same(specSlice(type, parent.spec), specSlice(type, spec))) return { type, mode: "update", source, reason: "its part of the design changed" };
    return { type, mode: "reuse", source };
  });
}

/** Share of element names two designs have in common (relative to the smaller one), from 0 to 1. */
export function designOverlap(a: DesignSpec, b: DesignSpec): number {
  const names = (s: DesignSpec) =>
    new Set(
      [...s.actors, ...s.components, ...s.externalSystems, ...s.dataStores, ...s.dataEntities].map((x) => norm(x.name)),
    );
  const A = names(a);
  const B = names(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const n of A) if (B.has(n)) shared++;
  return shared / Math.min(A.size, B.size);
}

/**
 * Is a follow-up actually a different system? The model's answer is checked against the designs themselves:
 * an "update" that shares almost no names with the old design is treated as new, and a "new_system" that
 * keeps most of the old design is treated as an update.
 */
export function isNewSystem(relation: "update" | "new_system", before: DesignSpec, after: DesignSpec): boolean {
  const overlap = designOverlap(before, after);
  return relation === "new_system" ? overlap < 0.5 : overlap < 0.15;
}
