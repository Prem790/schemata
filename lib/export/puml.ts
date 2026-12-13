/**
 * Reads the box-and-arrow PlantUML our generators write (component, package, deployment, class and state diagrams)
 * into a small graph, so other formats (Mermaid, draw.io) show exactly the diagram the user sees.
 *
 * Strict on purpose: any line it doesn't understand (a model-drawn diagram using other syntax) makes it return null,
 * and that export is simply not offered, instead of producing a diagram with parts silently missing.
 */

export type Shape =
  | "actor"
  | "component"
  | "interface"
  | "database"
  | "queue"
  | "storage"
  | "cloud"
  | "artifact"
  | "node"
  | "package"
  | "class"
  | "enum"
  | "state"
  | "start"
  | "end";

export type GNode = {
  id: string;
  label: string;
  shape: Shape;
  /** «stereotype» without the brackets, e.g. "ui", "gateway", "layer", "external". */
  stereotype?: string;
  /** The container (package or node) this element sits in. */
  parent?: string;
  /** Class attributes or enum values. */
  members?: string[];
};

export type GEdge = {
  from: string;
  to: string;
  dashed: boolean;
  /** Arrowhead at the target end. */
  arrow: boolean;
  label?: string;
  /** Multiplicities at each end (class diagrams). */
  fromLabel?: string;
  toLabel?: string;
};

export type Graph = { title: string; nodes: GNode[]; edges: GEdge[] };

const SKIP = /^(@startuml|@enduml|skinparam\b|hide\b|left to right direction|top to bottom direction|allowmixing)/;
const STEREO = /\s*<<([^>]+)>>/;

/** Turns PlantUML escapes in labels (\n) into spaces; labels stay one line. */
const text = (s: string) => s.replace(/\\n/g, " ").replace(/\s+/g, " ").trim();

export function parseStructure(code: string): Graph | null {
  const graph: Graph = { title: "", nodes: [], edges: [] };
  const byId = new Map<string, GNode>();
  const stack: string[] = [];
  let open: GNode | null = null; // a class or enum whose members are being read
  let anon = 0;

  const add = (node: GNode) => {
    if (byId.has(node.id)) return false;
    const parent = stack.at(-1);
    if (parent) node.parent = parent;
    byId.set(node.id, node);
    graph.nodes.push(node);
    return true;
  };
  const pseudo = (kind: "start" | "end") => {
    const id = `__${kind}`;
    if (!byId.has(id)) {
      const node: GNode = { id, label: kind === "start" ? "start" : "end", shape: kind };
      byId.set(id, node);
      graph.nodes.push(node);
    }
    return id;
  };

  for (const raw of code.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line || SKIP.test(line) || line.startsWith("'")) continue;

    if (open) {
      if (line === "}") open = null;
      else open.members!.push(text(line));
      continue;
    }
    if (line === "}") {
      if (!stack.length) return null;
      stack.pop();
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^title\s+(.+)$/))) {
      graph.title = text(m[1]);
      continue;
    }
    // Containers: package "Label" [as ID] [<<s>>] {   /   node "Label" as ID [<<s>>] [{]
    if ((m = line.match(/^(package|node)\s+"([^"]*)"(?:\s+as\s+(\w+))?((?:\s*<<[^>]+>>)?)\s*(\{)?$/))) {
      const id = m[3] ?? `__pkg${++anon}`;
      const stereotype = m[4].match(STEREO)?.[1];
      if (!add({ id, label: text(m[2]), shape: m[1] as "package" | "node", ...(stereotype ? { stereotype } : {}) })) return null;
      if (m[5]) stack.push(id);
      continue;
    }
    // Elements: actor|cloud|database|queue|storage|artifact "Label" as ID [<<s>>]
    if ((m = line.match(/^(actor|cloud|database|queue|storage|artifact)\s+"([^"]*)"\s+as\s+(\w+)((?:\s*<<[^>]+>>)?)$/))) {
      const stereotype = m[4].match(STEREO)?.[1];
      if (!add({ id: m[3], label: text(m[2]), shape: m[1] as Shape, ...(stereotype ? { stereotype } : {}) })) return null;
      continue;
    }
    // Components: [Label] [<<s>>] as ID
    if ((m = line.match(/^\[([^\]]+)\]((?:\s*<<[^>]+>>)?)\s+as\s+(\w+)$/))) {
      const stereotype = m[2].match(STEREO)?.[1];
      if (!add({ id: m[3], label: text(m[1]), shape: "component", ...(stereotype ? { stereotype } : {}) })) return null;
      continue;
    }
    // Interfaces: () "Label" as ID
    if ((m = line.match(/^\(\)\s+"([^"]*)"\s+as\s+(\w+)$/))) {
      if (!add({ id: m[2], label: text(m[1]), shape: "interface" })) return null;
      continue;
    }
    // Classes and enums with their members: class "Label" as ID {   /   enum Name {
    if ((m = line.match(/^class\s+"([^"]*)"\s+as\s+(\w+)\s*\{$/)) || (m = line.match(/^(enum)\s+(\w+)\s*\{$/))) {
      const isEnum = m[1] === "enum";
      const node: GNode = { id: m[2], label: isEnum ? m[2] : text(m[1]), shape: isEnum ? "enum" : "class", members: [] };
      if (!add(node)) return null;
      open = node;
      continue;
    }
    // States: state "Label" as ID
    if ((m = line.match(/^state\s+"([^"]*)"\s+as\s+(\w+)$/))) {
      if (!add({ id: m[2], label: text(m[1]), shape: "state" })) return null;
      continue;
    }
    // Links: A ["m1"] (-->|..>|--|-|..) ["m2"] B [: label]
    if ((m = line.match(/^(\[\*\]|\w+)\s+(?:"([^"]*)"\s+)?(-->|\.\.>|--|-|\.\.)\s+(?:"([^"]*)"\s+)?(\[\*\]|\w+)(?:\s*:\s*(.*))?$/))) {
      const from = m[1] === "[*]" ? pseudo("start") : m[1];
      const to = m[5] === "[*]" ? pseudo("end") : m[5];
      const style = m[3];
      graph.edges.push({
        from,
        to,
        dashed: style.startsWith("."),
        arrow: style.endsWith(">"),
        ...(m[6] ? { label: text(m[6]) } : {}),
        ...(m[2] ? { fromLabel: m[2] } : {}),
        ...(m[4] ? { toLabel: m[4] } : {}),
      });
      continue;
    }
    return null; // syntax we don't read: don't guess
  }
  if (stack.length || open) return null;
  // Every link must join declared elements.
  if (graph.edges.some((e) => !byId.has(e.from) || !byId.has(e.to))) return null;
  return graph;
}
