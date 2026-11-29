import type { DesignSpec } from "@/lib/schemas";
import { DIAGRAM_LABELS, type DiagramType } from "@/lib/uml/types";

/**
 * A shorter design when fewer diagrams are asked for. The design JSON is the slowest answer to generate, and a few
 * sections are only drawn by specific diagram types. Core sections (goals, actors, components, external systems,
 * data stores, interactions) are always filled: every check and most diagrams depend on them.
 */
const OPTIONAL: { section: "dataEntities" | "stateMachines" | "deployment"; label: string; usedBy: DiagramType[] }[] = [
  { section: "dataEntities", label: "dataEntities (and every data store's holds)", usedBy: ["class", "object"] },
  { section: "stateMachines", label: "stateMachines", usedBy: ["state", "timing"] },
  { section: "deployment", label: "deployment", usedBy: ["deployment"] },
];

const needed = (types: DiagramType[]) => OPTIONAL.filter((o) => o.usedBy.some((t) => types.includes(t)));
const skipped = (types: DiagramType[]) => OPTIONAL.filter((o) => !o.usedBy.some((t) => types.includes(t)));

/** Added to a new design request: which sections to leave empty for the diagrams asked for. */
export function scopeNote(types: DiagramType[]): string {
  const skip = skipped(types);
  if (!skip.length) return "";
  return `\n\nDiagrams requested: ${types.map((t) => DIAGRAM_LABELS[t]).join(", ")}. To keep the design short, return an empty list [] for: ${skip
    .map((o) => o.label)
    .join(", ")}. Fill every other section fully.`;
}

/** Added to an update request: sections that the newly requested diagrams need but the current design left empty. */
export function fillNote(types: DiagramType[], spec: DesignSpec): string {
  const missing = needed(types).filter((o) => spec[o.section].length === 0);
  if (!missing.length) return "";
  return `\n\nThe requested diagrams (${types.map((t) => DIAGRAM_LABELS[t]).join(", ")}) need these sections, which are empty in the current spec. Fill them now: ${missing
    .map((o) => o.label)
    .join(", ")}.`;
}

/** Enforces the scope in code, whatever the model returned, so checks never trip over half-filled optional sections. */
export function trimToScope(spec: DesignSpec, types: DiagramType[]): DesignSpec {
  const skip = new Set(skipped(types).map((o) => o.section));
  if (!skip.size) return spec;
  return {
    ...spec,
    dataEntities: skip.has("dataEntities") ? [] : spec.dataEntities,
    dataStores: skip.has("dataEntities") ? spec.dataStores.map((d) => ({ ...d, holds: [] })) : spec.dataStores,
    stateMachines: skip.has("stateMachines") ? [] : spec.stateMachines,
    deployment: skip.has("deployment") ? [] : spec.deployment,
  };
}
