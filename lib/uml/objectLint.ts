import type { DesignSpec } from "@/lib/schemas";

/**
 * Object diagrams stay model-drawn (they need believable example values), so we check them against the domain
 * model instead: every object is an instance of a declared entity, every link matches a declared relation, and
 * the snapshot stays small enough to read.
 */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const MAX_OBJECTS = 10;

type Obj = { alias: string; cls: string };

function objectsOf(code: string): Obj[] {
  const out: Obj[] = [];
  // object "name : Class" as alias   |   object "name:Class" as alias   |   object alias  (no class)
  const re = /^\s*object\s+(?:"([^"]*)"\s+as\s+([A-Za-z0-9_.]+)|([A-Za-z0-9_.]+)(?:\s*:\s*([A-Za-z0-9_ ]+))?)/gm;
  for (let m: RegExpExecArray | null; (m = re.exec(code)); ) {
    if (m[1] !== undefined) {
      const colon = m[1].lastIndexOf(":");
      out.push({ alias: m[2], cls: colon >= 0 ? m[1].slice(colon + 1).trim() : "" });
    } else {
      out.push({ alias: m[3], cls: (m[4] ?? "").trim() });
    }
  }
  return out;
}

export function lintObjectDiagram(code: string, spec: DesignSpec): string[] {
  const issues: string[] = [];
  if (!spec.dataEntities.length) return issues;
  const entities = new Map(spec.dataEntities.map((e) => [norm(e.name), e.name]));
  const objects = objectsOf(code);
  if (objects.length > MAX_OBJECTS) issues.push(`Too many objects (${objects.length}); keep the snapshot to at most ${MAX_OBJECTS} records.`);

  const classOf = new Map<string, string>();
  for (const o of objects) {
    if (!o.cls) {
      issues.push(`Object ${o.alias} names no entity; write it as object "name : <Entity>" using one of: ${[...entities.values()].join(", ")}.`);
      continue;
    }
    const entity = entities.get(norm(o.cls));
    if (!entity) issues.push(`Object ${o.alias} is a "${o.cls}", which is not an entity in the design (use one of: ${[...entities.values()].join(", ")}).`);
    else classOf.set(o.alias, entity);
  }

  const related = new Set<string>();
  for (const e of spec.dataEntities) for (const r of e.relations) {
    related.add(`${norm(e.name)}|${norm(r.target)}`);
    related.add(`${norm(r.target)}|${norm(e.name)}`);
  }
  const linkRe = /^\s*([A-Za-z0-9_.]+)\s+[-.]+(?:>|\|>)?\s+([A-Za-z0-9_.]+)/gm;
  const reported = new Set<string>();
  for (let m: RegExpExecArray | null; (m = linkRe.exec(code)); ) {
    const a = classOf.get(m[1]);
    const b = classOf.get(m[2]);
    if (!a || !b || a === b) continue;
    const key = `${norm(a)}|${norm(b)}`;
    if (related.has(key) || reported.has(key)) continue;
    reported.add(key);
    issues.push(`Link ${m[1]} - ${m[2]} joins a ${a} and a ${b}, but the domain model has no relation between them.`);
  }
  return issues;
}
