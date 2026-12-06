import type { DesignSpec } from "@/lib/schemas";
import type { DiagramType } from "./types";

/** The main flow: the one marked primary, else the interaction with the most steps. */
export function primaryInteraction(spec: DesignSpec) {
  return spec.interactions.find((i) => i.kind === "primary") ?? [...spec.interactions].sort((a, b) => b.steps.length - a.steps.length)[0];
}

/**
 * Elements from the spec that a diagram of this type must show. This turns "is the diagram
 * complete?" into a deterministic check instead of trusting the model.
 */
export function requiredElements(type: DiagramType, spec: DesignSpec): string[] {
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  switch (type) {
    case "component":
    case "composite-structure":
      return uniq([
        ...spec.components.map((c) => c.name),
        ...spec.externalSystems.map((e) => e.name),
        ...spec.dataStores.map((d) => d.name),
      ]);
    case "package":
      return uniq(spec.components.map((c) => c.name));
    case "deployment":
      return uniq([...spec.deployment.map((d) => d.node), ...spec.dataStores.map((d) => d.name)]);
    case "class":
      return uniq(spec.dataEntities.map((e) => e.name));
    case "object":
      // An object diagram is one example scenario, kept small to stay readable: at most 10 records.
      return uniq(spec.dataEntities.map((e) => e.name)).slice(0, 10);
    case "sequence":
    case "communication": {
      const main = primaryInteraction(spec);
      return main ? uniq(main.steps.flatMap((s) => [s.from, s.to])) : [];
    }
    case "usecase":
      return uniq(spec.actors.map((a) => a.name));
    case "state": {
      const m = spec.stateMachines[0];
      return m ? uniq(m.states) : [];
    }
    case "profile":
      return profileStereotypes(spec);
    default:
      return [];
  }
}

const STEREOTYPE_NAMES: Record<string, string> = {
  ui: "UI",
  worker: "Worker",
  scheduler: "Scheduler",
  gateway: "Gateway",
  library: "Library",
};

/** The stereotypes the other diagrams use for this design: one per special component kind, plus External. */
export function profileStereotypes(spec: DesignSpec): string[] {
  const kinds = [...new Set(spec.components.map((c) => c.kind))].filter((k) => STEREOTYPE_NAMES[k]);
  return [...kinds.map((k) => STEREOTYPE_NAMES[k]), ...(spec.externalSystems.length ? ["External"] : [])];
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Names from `required` that do not appear in the PlantUML code (ignoring case, spaces and punctuation). */
export function findMissing(code: string, required: string[]): string[] {
  const haystack = squash(code);
  return required.filter((name) => !haystack.includes(squash(name)));
}
