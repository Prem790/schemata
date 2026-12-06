import type { DesignSpec, SpecPatch, SpecSection } from "@/lib/schemas";

/**
 * Applies a design fix returned as a patch: items with the same key replace the old ones, new items are added,
 * listed items are removed. Keys: name (most sections), entity (state machines), node (deployment), id (goals).
 */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const keyOf: Record<SpecSection, (x: any) => string> = {
  goals: (x) => x.id,
  actors: (x) => x.name,
  externalSystems: (x) => x.name,
  components: (x) => x.name,
  dataStores: (x) => x.name,
  dataEntities: (x) => x.name,
  interactions: (x) => x.name,
  stateMachines: (x) => x.entity,
  deployment: (x) => x.node,
};

export function applySpecPatch(spec: DesignSpec, patch: SpecPatch): DesignSpec {
  const out = structuredClone(spec) as Record<string, any>;
  for (const section of Object.keys(keyOf) as SpecSection[]) {
    const key = keyOf[section];
    let items: any[] = out[section];
    const removed = new Set((patch.remove ?? []).filter((r) => r.section === section).map((r) => norm(r.name)));
    if (removed.size) items = items.filter((x) => !removed.has(norm(key(x))));
    for (const p of patch[section] ?? []) {
      const i = items.findIndex((x) => norm(key(x)) === norm(key(p)));
      if (i >= 0) items[i] = p;
      else items.push(p);
    }
    out[section] = items;
  }
  out.assumptions = [...new Set([...out.assumptions, ...(patch.assumptions ?? [])])];
  if (patch.essentials?.length && out.requirements) out.requirements = { ...out.requirements, essentials: patch.essentials };
  return out as DesignSpec;
}
