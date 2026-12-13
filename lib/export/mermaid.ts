import type { DiagramType } from "@/lib/uml/types";
import { type GEdge, type GNode, type Graph, parseStructure } from "./puml";

/**
 * Mermaid versions of the diagrams Mermaid can express, translated from the PlantUML that was drawn (so they show
 * the same parts and messages). Returns null when the type has no Mermaid equivalent or the PlantUML uses syntax
 * we don't translate.
 */
export const MERMAID_TYPES: DiagramType[] = ["sequence", "class", "state", "activity", "component", "package", "deployment"];

export function toMermaid(type: DiagramType, plantuml: string): string | null {
  switch (type) {
    case "sequence":
      return sequence(plantuml);
    case "activity":
      return activity(plantuml);
    case "class": {
      const g = parseStructure(plantuml);
      return g && classDiagram(g);
    }
    case "state": {
      const g = parseStructure(plantuml);
      return g && stateDiagram(g);
    }
    case "component":
    case "package":
    case "deployment": {
      const g = parseStructure(plantuml);
      return g && flowchart(g);
    }
    default:
      return null;
  }
}

// Mermaid text is quoted where it can be; quotes inside become an entity, and characters that end a label are
// replaced, so a name can never break the diagram.
const q = (s: string) => `"${s.replace(/"/g, "#quot;").replace(/</g, "#lt;").replace(/>/g, "#gt;").replace(/[\r\n]+/g, " ")}"`;
const plain = (s: string) => s.replace(/[;#]/g, ",").replace(/[\r\n]+/g, " ").trim();
const id = (s: string) => `n_${s.replace(/[^A-Za-z0-9_]/g, "_")}`;
const header = (title: string) => (title ? ["---", `title: ${q(title)}`, "---"] : []);
const lines = (code: string) =>
  code
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^(@startuml|@enduml|skinparam\b|'|hide footbox)/.test(l));

// ---------------------------------------------------------------- sequence

function sequence(code: string): string | null {
  const out = ["sequenceDiagram"];
  const ids: string[] = [];
  const pid = (alias: string) => `p_${alias.replace(/[^A-Za-z0-9_]/g, "_")}`;
  const span = () => (ids.length > 1 ? `${ids[0]},${ids.at(-1)}` : ids[0]);
  for (const line of lines(code)) {
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^title\s+(.+)$/))) out.push(`  title ${plain(m[1])}`);
    else if (line === "autonumber") out.push("  autonumber");
    else if ((m = line.match(/^(actor|participant|boundary|control|entity|database|collections|queue)\s+"([^"]*)"\s+as\s+(\w+)(?:\s*<<[^>]+>>)?$/))) {
      ids.push(pid(m[3]));
      out.push(`  ${m[1] === "actor" ? "actor" : "participant"} ${pid(m[3])} as ${plain(m[2])}`);
    } else if ((m = line.match(/^(\w+)\s*(->>|-->>|-->|->)\s*(\w+)\s*(?::\s*(.*))?$/))) {
      // PlantUML -> (call), ->> (async), --> (reply)  →  Mermaid ->> (call), -) (async), -->> (reply)
      const arrow = { "->": "->>", "->>": "-)", "-->": "-->>", "-->>": "--)" }[m[2]]!;
      out.push(`  ${pid(m[1])}${arrow}${pid(m[3])}: ${plain(m[4] ?? "")}`);
    } else if ((m = line.match(/^(alt|else|opt|loop|par|critical|break)\b\s*(.*)$/))) out.push(`  ${m[1]} ${plain(m[2])}`.trimEnd());
    else if (line === "end") out.push("  end");
    else if ((m = line.match(/^(activate|deactivate)\s+(\w+)$/))) out.push(`  ${m[1]} ${pid(m[2])}`);
    else if ((m = line.match(/^note across\s*:\s*(.*)$/)) && ids.length) out.push(`  Note over ${span()}: ${plain(m[1]).replace(/\\n/g, "<br/>")}`);
    else if ((m = line.match(/^note (over|left of|right of)\s+([\w\s,]+?)\s*:\s*(.*)$/))) {
      const at = m[2].split(",").map((s) => pid(s.trim()));
      out.push(`  Note ${m[1]} ${at.slice(0, 2).join(",")}: ${plain(m[3]).replace(/\\n/g, "<br/>")}`);
    } else if ((m = line.match(/^ref over\s+([\w\s,]+?)\s*:\s*(.*)$/))) {
      const over = m[1].split(",").map((s) => pid(s.trim()));
      out.push(`  Note over ${over.length > 1 ? `${over[0]},${over.at(-1)}` : over[0]}: ref: ${plain(m[2])}`);
    } else return null;
  }
  return out.join("\n");
}

// ---------------------------------------------------------------- activity

/** Swimlane activity → flowchart: lanes become subgraphs, decisions diamonds, every stop an end. */
function activity(code: string): string | null {
  type Tip = { node: string; label?: string };
  const loose: string[] = []; // nodes outside any lane
  const links: string[] = [];
  const lanes = new Map<string, string[]>(); // lane -> its node declarations
  let lane = "";
  let n = 0;
  let title = "";
  let tips: Tip[] = [];
  const frames: { decision: string; ends: Tip[]; hadElse: boolean }[] = [];
  const node = (shape: (text: string) => string, label: string) => {
    const nid = `a${++n}`;
    const decl = `${nid}${shape(q(label))}`;
    if (lane) lanes.set(lane, [...(lanes.get(lane) ?? []), decl]);
    else loose.push(`  ${decl}`);
    for (const t of tips) links.push(`  ${t.node} -->${t.label ? `|${q(t.label)}|` : ""} ${nid}`);
    tips = [{ node: nid }];
    return nid;
  };
  for (const line of lines(code)) {
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^title\s+(.+)$/))) title = m[1].trim();
    else if ((m = line.match(/^\|([^|]+)\|$/))) lane = m[1].trim();
    else if (line === "start") node((t) => `([${t}])`, "start");
    else if ((m = line.match(/^:(.*);$/))) node((t) => `[${t}]`, m[1]);
    else if ((m = line.match(/^if\s*\((.*)\)\s*then\s*\((.*)\)$/))) {
      const d = node((t) => `{${t}}`, m[1]);
      frames.push({ decision: d, ends: [], hadElse: false });
      tips = [{ node: d, label: m[2] }];
    } else if ((m = line.match(/^elseif\s*\((.*)\)\s*then\s*\((.*)\)$/))) {
      const f = frames.at(-1);
      if (!f) return null;
      f.ends.push(...tips);
      tips = [{ node: f.decision, label: "no" }];
      const d = node((t) => `{${t}}`, m[1]);
      f.decision = d;
      tips = [{ node: d, label: m[2] }];
    } else if ((m = line.match(/^else\s*(?:\((.*)\))?$/))) {
      const f = frames.at(-1);
      if (!f) return null;
      f.ends.push(...tips);
      f.hadElse = true;
      tips = [{ node: f.decision, label: m[1] || "no" }];
    } else if (line === "endif") {
      const f = frames.pop();
      if (!f) return null;
      tips = [...f.ends, ...tips, ...(f.hadElse ? [] : [{ node: f.decision, label: "no" }])];
    } else if (line === "stop" || line === "end") {
      node((t) => `([${t}])`, "end");
      tips = [];
    } else return null;
  }
  if (frames.length) return null;
  // Each node is declared inside its lane's subgraph (a node belongs to the subgraph that declares it).
  const out = [...header(title), "flowchart TD", ...loose];
  let k = 0;
  for (const [name, members] of lanes) out.push(`  subgraph lane${++k}[${q(name)}]`, ...members.map((m) => `    ${m}`), "  end");
  return [...out, ...links].join("\n");
}

// ---------------------------------------------------------------- class and state

function classDiagram(g: Graph): string | null {
  if (!g.nodes.length || g.nodes.some((x) => x.shape !== "class" && x.shape !== "enum")) return null;
  const out = [...header(g.title), "classDiagram"];
  const member = (s: string) => s.replace(/[<>]/g, "~").replace(/[{}]/g, "");
  for (const c of g.nodes) {
    if (c.shape === "enum") out.push(`  class ${id(c.id)}[${q(c.label)}] {`, "    <<enumeration>>", ...(c.members ?? []).map((v) => `    ${member(v)}`), "  }");
    else out.push(`  class ${id(c.id)}[${q(c.label)}] {`, ...(c.members ?? []).map((v) => `    ${member(v)}`), "  }");
  }
  for (const e of g.edges) {
    const line = e.arrow ? (e.dashed ? "..>" : "-->") : e.dashed ? ".." : "--";
    const ends = `${e.fromLabel ? ` ${q(e.fromLabel)}` : ""} ${line}${e.toLabel ? ` ${q(e.toLabel)}` : ""} `;
    out.push(`  ${id(e.from)}${ends}${id(e.to)}${e.label ? ` : ${plain(e.label).replace(/:/g, " ")}` : ""}`);
  }
  return out.join("\n");
}

function stateDiagram(g: Graph): string | null {
  if (!g.nodes.some((x) => x.shape === "state") || g.nodes.some((x) => !["state", "start", "end"].includes(x.shape))) return null;
  const out = [...header(g.title), "stateDiagram-v2"];
  for (const s of g.nodes) if (s.shape === "state") out.push(`  state ${q(s.label)} as ${id(s.id)}`);
  const ref = (x: string) => (x === "__start" || x === "__end" ? "[*]" : id(x));
  for (const e of g.edges) out.push(`  ${ref(e.from)} --> ${ref(e.to)}${e.label ? ` : ${plain(e.label).replace(/:/g, " ")}` : ""}`);
  return out.join("\n");
}

// ---------------------------------------------------------------- component, package, deployment

const SHAPE: Partial<Record<GNode["shape"], (label: string) => string>> = {
  actor: (l) => `([${l}])`,
  component: (l) => `[${l}]`,
  interface: (l) => `((${l}))`,
  database: (l) => `[(${l})]`,
  queue: (l) => `[[${l}]]`,
  storage: (l) => `[(${l})]`,
  cloud: (l) => `{{${l}}}`,
  artifact: (l) => `[${l}]`,
  node: (l) => `[${l}]`,
  package: (l) => `[${l}]`,
};

/** Boxes and arrows as a flowchart; packages and deployment nodes that hold parts become subgraphs. */
function flowchart(g: Graph): string | null {
  const containers = new Set(g.nodes.filter((x) => g.nodes.some((c) => c.parent === x.id)).map((x) => x.id));
  const labelOf = (x: GNode) => {
    const st = x.stereotype && x.stereotype !== "layer" ? `«${x.stereotype}» ` : "";
    return q(`${st}${x.label}`);
  };
  const out = [...header(g.title), "flowchart TB"];
  const emit = (parent: string | undefined, indent: string) => {
    for (const x of g.nodes.filter((n) => n.parent === parent)) {
      if (containers.has(x.id)) {
        out.push(`${indent}subgraph ${id(x.id)}[${labelOf(x)}]`);
        emit(x.id, `${indent}  `);
        out.push(`${indent}end`);
      } else {
        const shape = SHAPE[x.shape];
        if (!shape) return false;
        out.push(`${indent}${id(x.id)}${shape(labelOf(x))}`);
      }
    }
    return true;
  };
  if (!emit(undefined, "  ")) return null;
  const arrow = (e: GEdge) => (e.dashed ? (e.arrow ? "-.->" : "-.-") : e.arrow ? "-->" : "---");
  for (const e of g.edges) out.push(`  ${id(e.from)} ${arrow(e)}${e.label ? `|${q(e.label)}|` : ""} ${id(e.to)}`);
  return out.join("\n");
}
