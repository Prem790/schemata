import type { DesignSpec, Interaction, Step } from "@/lib/schemas";
import { profileStereotypes } from "./coverage";
import { type Element, allSteps, boundaryName, clean, drawableFlows, elementIndex, label, meaningful, norm } from "./fromSpec";

/**
 * The other diagram types drawn from the design by code, like component and sequence: one source of names for
 * every diagram, so an actor, entity, state or part can never differ between diagrams. Rules follow Ambler's
 * "Elements of UML Style" (Agile Modeling), the PlantUML reference and uml-diagrams.org.
 */

const safeId = (prefix: string, name: string, taken: Set<string>) => {
  const base = `${prefix}${name.replace(/[^A-Za-z0-9_]/g, "") || "X"}`;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}${n}`;
  taken.add(id);
  return id;
};

/** Steps that answer an earlier call in the same list (drawn as replies elsewhere, not as new actions/messages). */
function isAnswer(steps: Step[], k: number): boolean {
  // Only a synchronous return answers a call; an async message back ("record rejection" pushed later) is a new message.
  if (steps[k].async) return false;
  return steps.slice(0, k).some((c) => !c.async && norm(c.from) === norm(steps[k].to) && norm(c.to) === norm(steps[k].from));
}

function goalIdsOf(i: Interaction) {
  return new Set((i.satisfies ?? []).map(norm));
}

// ---------------------------------------------------------------- use case

/**
 * Actors on the left, outside systems on the right as secondary actors, use cases (the user's goals) inside the
 * system boundary. An actor is linked to a use case only when it takes part in a flow that delivers it; lines have
 * no arrowheads and actors never connect to each other.
 */
export function usecaseFromSpec(spec: DesignSpec): string {
  const taken = new Set<string>();
  const constraintIds = new Set((spec.requirements?.constraints ?? []).map((c) => norm(c.id)));
  const goals = spec.goals.filter((g) => !constraintIds.has(norm(g.id)));
  const actors = spec.actors.map((a) => ({ name: a.name, id: safeId("A_", a.name, taken) }));
  const externals = spec.externalSystems.map((e) => ({ name: e.name, id: safeId("X_", e.name, taken) }));
  const ucs = goals.map((g) => ({ goal: g, id: safeId("UC_", g.id, taken) }));
  const out = ["@startuml", `title ${clean(spec.title)}: use cases`, "left to right direction"];
  for (const a of actors) out.push(`actor "${clean(a.name)}" as ${a.id}`);
  out.push(`rectangle "${boundaryName(spec)}" {`);
  for (const u of ucs) out.push(`  usecase "${label(u.goal.description).replace(/\.$/, "")}" as ${u.id}`);
  out.push("}");
  for (const x of externals) out.push(`actor "${clean(x.name)}" as ${x.id} <<system>>`);

  // Who takes part in each goal. One flow often delivers several goals, so "appears in the flow" is too coarse.
  // A party is linked when the goal lists it, when the goal's text names it ("Residents receive SMS updates",
  // "route the order to a merchant"), or, for a person, when they use an app that delivers the goal; an outside
  // system is also linked when it talks directly to a part that delivers the goal (the SMS gateway's provider).
  const uiNames = new Set(spec.components.filter((c) => c.kind === "ui").map((c) => norm(c.name)));
  const flowsOf = (u: (typeof ucs)[number]) => spec.interactions.filter((i) => goalIdsOf(i).has(norm(u.goal.id)));
  const talks = (f: Interaction, a: string, b: string) =>
    allSteps(f).some((s) => (norm(s.from) === a && norm(s.to) === b) || (norm(s.from) === b && norm(s.to) === a));
  const named = (u: (typeof ucs)[number], name: string) => {
    const words = clean(name).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    const text = ` ${u.goal.description.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
    return words.length > 0 && text.includes(` ${words.join(" ")}`);
  };
  const listed = (u: (typeof ucs)[number], name: string) => u.goal.coveredBy.some((c) => norm(c) === norm(name));
  const usesGoalApp = (u: (typeof ucs)[number], name: string) => {
    const apps = u.goal.coveredBy.map(norm).filter((p) => uiNames.has(p));
    return flowsOf(u).some((f) => apps.some((ui) => talks(f, norm(name), ui)));
  };
  const inCovered = listed;
  const talksToCovered = (u: (typeof ucs)[number], name: string) =>
    flowsOf(u).some((f) => u.goal.coveredBy.some((p) => talks(f, norm(name), norm(p))));
  // A goal that lists no app belongs to the people whose app talks to a part that delivers it.
  const usesAppOfPart = (u: (typeof ucs)[number], name: string) => {
    if (u.goal.coveredBy.some((p) => uiNames.has(norm(p)))) return false;
    const parts = u.goal.coveredBy.map(norm);
    return flowsOf(u).some((f) => [...uiNames].some((ui) => talks(f, norm(name), ui) && parts.some((p) => talks(f, ui, p))));
  };
  const personInvolved = (u: (typeof ucs)[number], name: string) => listed(u, name) || usesGoalApp(u, name) || usesAppOfPart(u, name);
  const systemInvolved = (u: (typeof ucs)[number], name: string) =>
    flowsOf(u).some((f) => allSteps(f).some((s) => norm(s.from) === norm(name) || norm(s.to) === norm(name)));
  const lines = new Set<string>();
  for (const u of ucs) {
    // When the text names several people ("the building manager can assign a technician"), the one who does it is
    // the one using the goal's app, else the one named first (the subject).
    let namedPeople = actors.filter((a) => named(u, a.name));
    if (namedPeople.length > 1) {
      const appUsers = namedPeople.filter((a) => usesGoalApp(u, a.name));
      const at = (a: { name: string }) => ` ${u.goal.description.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `.indexOf(` ${clean(a.name).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2).join(" ")}`);
      namedPeople = appUsers.length ? appUsers : [namedPeople.reduce((x, y) => (at(y) < at(x) ? y : x))];
    }
    for (const a of namedPeople.length ? namedPeople : actors.filter((a) => personInvolved(u, a.name))) lines.add(`${a.id} -- ${u.id}`);
    for (const x of externals) if (named(u, x.name) || inCovered(u, x.name)) lines.add(`${u.id} -- ${x.id}`);
    // No person found: the goal belongs to the person who starts a flow that delivers it (else the main user).
    if (!actors.some((a) => lines.has(`${a.id} -- ${u.id}`))) {
      const flow = spec.interactions.find((i) => goalIdsOf(i).has(norm(u.goal.id)));
      const starter = actors.find((a) => flow && norm(flow.steps[0]?.from ?? "") === norm(a.name)) ?? actors[0];
      if (starter) lines.add(`${starter.id} -- ${u.id}`);
    }
  }
  // An outside system no goal names still appears where it works with what delivers a goal (else where it takes part).
  for (const x of externals) {
    if ([...lines].some((l) => l.endsWith(` ${x.id}`))) continue;
    const near = ucs.filter((u) => talksToCovered(u, x.name));
    for (const u of near.length ? near : ucs.filter((u) => systemInvolved(u, x.name))) lines.add(`${u.id} -- ${x.id}`);
  }
  out.push(...lines, "@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- class

const MULTIPLICITY: Record<string, [string, string, string]> = {
  "has-many": ['"1"', "--", '"0..*"'],
  "has-one": ['"1"', "--", '"1"'],
  "belongs-to": ['"0..*"', "--", '"1"'],
  references: ['"0..*"', "-->", '"1"'],
};

/** The state machine that describes an entity, if any (its states become the entity's status enum). */
function machineFor(spec: DesignSpec, entity: string) {
  return spec.stateMachines.find((m) => norm(m.entity) === norm(entity));
}

/**
 * The domain model: every entity with typed attributes, every relation with multiplicities and a label. An entity
 * with a state machine gets a status enum whose values are exactly that machine's states.
 */
export function classFromSpec(spec: DesignSpec): string {
  const taken = new Set<string>();
  const ids = new Map(spec.dataEntities.map((e) => [norm(e.name), safeId("C_", e.name, taken)]));
  const out = ["@startuml", `title ${clean(spec.title)}: domain model`];
  for (const e of spec.dataEntities) {
    const id = ids.get(norm(e.name))!;
    const machine = machineFor(spec, e.name);
    const enumName = machine ? `${e.name.replace(/[^A-Za-z0-9]/g, "")}Status` : "";
    const attrs = e.attributes
      .map((a) => clean(a).replace(/[{}]/g, ""))
      .filter((a) => a && !(machine && /^status\b/i.test(a)));
    if (machine) attrs.push(`status: ${enumName}`);
    out.push(`class "${clean(e.name)}" as ${id} {`, ...attrs.map((a) => `  ${a}`), "}");
    if (machine) {
      out.push(`enum ${enumName} {`, ...machine.states.filter((st) => st !== "[*]").map((st) => `  ${st.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`), "}");
      out.push(`${id} --> ${enumName}`);
    }
  }
  // One line per pair: "Ride has many updates" and "update belongs to Ride" are the same association.
  const drawn = new Set<string>();
  for (const e of spec.dataEntities) {
    for (const r of e.relations) {
      const to = ids.get(norm(r.target));
      if (!to) continue;
      const pair = [norm(e.name), norm(r.target)].sort().join("|");
      if (drawn.has(pair)) continue;
      drawn.add(pair);
      const [m1, line, m2] = MULTIPLICITY[r.kind] ?? MULTIPLICITY.references;
      out.push(`${ids.get(norm(e.name))} ${m1} ${line} ${m2} ${to}${r.label ? ` : ${label(r.label)}` : ""}`);
    }
  }
  out.push("@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- state

/** The core entity's lifecycle: one start, events on transitions, states with no way out drawn as final. */
export function stateFromSpec(spec: DesignSpec): string {
  const m = spec.stateMachines[0];
  const out = ["@startuml", `title ${clean(spec.title)}: ${m ? clean(m.entity) : "entity"} lifecycle`];
  if (!m) return [...out, "@enduml"].join("\n");
  const taken = new Set<string>();
  const states = m.states.filter((st) => st !== "[*]");
  const ids = new Map(states.map((st) => [norm(st), safeId("S_", st, taken)]));
  for (const st of states) out.push(`state "${clean(st)}" as ${ids.get(norm(st))}`);
  const id = (st: string) => (st === "[*]" ? "[*]" : ids.get(norm(st)));
  const hasIncoming = new Set(m.transitions.filter((t) => t.from !== "[*]").map((t) => norm(t.to)));
  const explicitStart = m.transitions.some((t) => t.from === "[*]");
  const first = states.find((st) => !hasIncoming.has(norm(st))) ?? states[0];
  if (!explicitStart && first) out.push(`[*] --> ${id(first)}`);
  for (const t of m.transitions) {
    const a = id(t.from);
    const b = id(t.to);
    if (a && b) out.push(`${a} --> ${b}${t.event ? ` : ${label(t.event)}` : ""}`);
  }
  const hasOutgoing = new Set(m.transitions.map((t) => norm(t.from)));
  const explicitEnd = m.transitions.some((t) => t.to === "[*]");
  if (!explicitEnd) for (const st of states) if (!hasOutgoing.has(norm(st))) out.push(`${id(st)} --> [*]`);
  out.push("@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- communication

/**
 * The same main scenario as the sequence diagram, drawn as a network: numbered messages on the links between the
 * participants (answers left out, as Ambler advises for returns that add nothing; failure messages carry their
 * condition).
 */
export function communicationFromSpec(spec: DesignSpec): string {
  const flow = drawableFlows(spec)[0];
  const index = elementIndex(spec);
  const out = ["@startuml", `title ${clean(spec.title)}: ${flow ? label(flow.name) : "main flow"} (communication)`, "allowmixing"];
  if (!flow) return [...out, "@enduml"].join("\n");
  const used = new Map<string, Element>();
  for (const s of allSteps(flow)) for (const n of [s.from, s.to]) {
    const e = index.get(norm(n));
    if (e) used.set(e.alias, e);
  }
  for (const e of used.values()) {
    if (e.kind.group === "actor") out.push(`actor "${clean(e.name)}" as ${e.alias}`);
    else if (e.kind.group === "store") out.push(`${e.kind.kind === "queue" ? "queue" : "database"} "${clean(e.name)}" as ${e.alias}`);
    else out.push(`object "${clean(e.name)}" as ${e.alias}${e.kind.group === "external" ? " <<external>>" : ""}`);
  }
  const links = new Map<string, string[]>();
  const add = (s: Step, num: string) => {
    const a = index.get(norm(s.from));
    const b = index.get(norm(s.to));
    if (!a || !b || a === b) return;
    const key = `${a.alias}>${b.alias}`;
    links.set(key, [...(links.get(key) ?? []), `${num}: ${label(s.message)}`]);
  };
  let n = 0;
  const main = flow.steps;
  main.forEach((s, k) => {
    if (isAnswer(main, k)) return;
    n += 1;
    add(s, String(n));
    for (const [ai, alt] of (flow.alternatives ?? []).entries()) {
      if (alt.afterStep !== k + 1) continue;
      const letter = String.fromCharCode(97 + ai);
      let m = 0;
      alt.steps.forEach((as, j) => {
        if (isAnswer([...main.slice(0, k + 1), ...alt.steps], k + 1 + j)) return;
        m += 1;
        add(as, `${n}${letter}.${m} [${label(alt.condition)}]`);
      });
    }
  });
  for (const [key, msgs] of links) {
    const [a, b] = key.split(">");
    out.push(`${a} --> ${b} : ${msgs.slice(0, 4).join("\\n")}${msgs.length > 4 ? "\\n…" : ""}`);
  }
  out.push("@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- activity

/**
 * The main scenario as an activity: one lane for the person, one for our system, one per outside party (at most
 * five lanes, as Ambler advises). Each request becomes an action in the sender's lane; each failure becomes a
 * decision whose branch ends with the user's outcome. No dead ends: every path reaches an end.
 */
export function activityFromSpec(spec: DesignSpec): string {
  const flow = drawableFlows(spec)[0];
  const index = elementIndex(spec);
  const out = ["@startuml", `title ${clean(spec.title)}: ${flow ? label(flow.name) : "main flow"} (activity)`];
  if (!flow) return [...out, "start", "stop", "@enduml"].join("\n");
  const starter = index.get(norm(flow.steps[0]?.from ?? ""));
  // Outcomes go to a person who takes part in this flow (the starter if it is one); never an invented "User".
  const person =
    starter?.kind.group === "actor"
      ? starter
      : allSteps(flow).flatMap((s) => [s.from, s.to]).map((n) => index.get(norm(n))).find((e) => e?.kind.group === "actor");
  const personLane = person ? clean(person.name) : "System";
  const externals = [...new Set(allSteps(flow).flatMap((s) => [s.from, s.to]).filter((n) => index.get(norm(n))?.kind.group === "external"))];
  const groupExternals = externals.length > 3;
  const laneOf = (n: string): string => {
    const e = index.get(norm(n));
    if (!e) return "System";
    if (e.kind.group === "actor") return clean(e.name);
    if (e.kind.group === "external") return groupExternals ? "Outside parties" : clean(e.name);
    return "System";
  };
  let lane = "";
  const enter = (l: string) => {
    if (l !== lane) {
      out.push(`|${l.replace(/\|/g, "/")}|`);
      lane = l;
    }
  };
  const action = (s: Step) => {
    enter(laneOf(s.from));
    out.push(`:${label(s.message)};`);
  };
  enter(starter ? laneOf(starter.name) : personLane);
  out.push("start");
  const steps = flow.steps;
  const alts = (flow.alternatives ?? []).slice().sort((a, b) => a.afterStep - b.afterStep);
  const path = (from: number) => {
    for (let k = from; k <= steps.length; k++) {
      const here = alts.filter((a) => a.afterStep === k);
      if (here.length) {
        here.forEach((alt, j) => {
          out.push(`${j === 0 ? "if" : "elseif"} (${label(alt.condition)}?) then (yes)`);
          alt.steps.forEach((s, x) => {
            if (!isAnswer([...steps.slice(0, k), ...alt.steps], k + x)) action(s);
          });
          enter(personLane);
          out.push(`:${label(alt.outcome || "told it failed")};`, "stop");
        });
        out.push("else (no)");
        path2(k);
        out.push("endif");
        return;
      }
      if (k < steps.length && !isAnswer(steps, k) && norm(steps[k].from) !== norm(steps[k].to) && index.get(norm(steps[k].from))?.kind.group !== "store") action(steps[k]);
      else if (k < steps.length && norm(steps[k].from) === norm(steps[k].to)) action(steps[k]);
    }
    enter(personLane);
    const outcome = (flow.outcome ?? "").trim() || meaningful(steps[0]?.reply ?? "") || "done";
    out.push(`:${label(outcome)};`, "stop");
  };
  // The main path continues after a branch point with the remaining steps (and any later branches).
  const path2 = (k: number) => {
    const rest = alts.filter((a) => a.afterStep > k);
    const saved = alts.splice(0, alts.length, ...rest);
    path(k);
    alts.splice(0, alts.length, ...saved);
  };
  path(0);
  out.push("@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- interaction overview

/** How the flows fit together: the main flow, a decision on each of its failures, then the supporting flows. */
export function interactionOverviewFromSpec(spec: DesignSpec): string {
  const flows = drawableFlows(spec);
  const out = ["@startuml", `title ${clean(spec.title)}: interaction overview`, "start"];
  const [main, ...others] = flows;
  if (main) {
    out.push(`:ref ${label(main.name)};`);
    for (const alt of main.alternatives ?? []) {
      out.push(`if (${label(alt.condition)}?) then (yes)`, `:${label(alt.outcome || "failure handled")};`, "stop", "endif");
    }
  }
  for (const f of others) out.push(`:ref ${label(f.name)};`);
  out.push("stop", "@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- package

const LAYERS: { name: string; test: (e: Element) => boolean }[] = [
  { name: "Presentation", test: (e) => e.kind.group === "component" && e.kind.kind === "ui" },
  { name: "Services", test: (e) => e.kind.group === "component" && (e.kind.kind === "service" || e.kind.kind === "library") },
  { name: "Background", test: (e) => e.kind.group === "component" && (e.kind.kind === "worker" || e.kind.kind === "scheduler") },
  { name: "Integration", test: (e) => e.kind.group === "component" && e.kind.kind === "gateway" },
  { name: "Data", test: (e) => e.kind.group === "store" },
];

/** Who depends on whom, from the flows (each component's recomputed "requires"), as element names. */
function dependencies(spec: DesignSpec): [string, string][] {
  const index = elementIndex(spec);
  const pairs: [string, string][] = [];
  const has = (a: string, b: string) => pairs.some(([x, y]) => norm(x) === norm(a) && norm(y) === norm(b));
  for (const flow of spec.interactions) {
    for (const steps of [flow.steps, ...(flow.alternatives ?? []).map((a) => [...flow.steps.slice(0, a.afterStep), ...a.steps])]) {
      steps.forEach((s, k) => {
        const from = index.get(norm(s.from));
        const to = index.get(norm(s.to));
        if (!from || !to || from === to || isAnswer(steps, k)) return;
        if (from.kind.group !== "component" || to.kind.group === "actor") return;
        // A callback (the gateway or worker answering later) is not a second dependency: the caller depends on it.
        if (has(to.name, from.name) || has(from.name, to.name)) return;
        pairs.push([from.name, to.name]);
      });
    }
  }
  return pairs;
}

/** Folders per architectural layer (marked with a «layer» stereotype), with the dependencies between them. */
export function packageFromSpec(spec: DesignSpec): string {
  const index = elementIndex(spec);
  const out = ["@startuml", `title ${clean(spec.title)}: packages`];
  const layerOf = new Map<string, string>();
  const ids = new Map<string, string>();
  LAYERS.forEach((l, n) => {
    const members = [...index.values()].filter((e) => l.test(e));
    if (!members.length) return;
    const id = `P${n}`;
    ids.set(l.name, id);
    out.push(`package "${l.name}" as ${id} <<layer>> {`);
    for (const e of members) {
      layerOf.set(norm(e.name), l.name);
      out.push(e.kind.group === "store" ? `  ${e.kind.kind === "queue" ? "queue" : "database"} "${clean(e.name)}" as ${e.alias}` : `  [${clean(e.name)}] as ${e.alias}`);
    }
    out.push("}");
  });
  const externals = spec.externalSystems.filter((x) => dependencies(spec).some(([, t]) => norm(t) === norm(x.name)) || spec.interactions.some((i) => allSteps(i).some((s) => norm(s.from) === norm(x.name))));
  if (externals.length) {
    out.push(`package "External systems" as PX {`);
    for (const x of externals) {
      const e = index.get(norm(x.name))!;
      layerOf.set(norm(x.name), "External systems");
      out.push(`  [${clean(x.name)}] as ${e.alias}`);
    }
    out.push("}");
    ids.set("External systems", "PX");
  }
  const seen = new Set<string>();
  for (const [a, b] of dependencies(spec)) {
    const la = layerOf.get(norm(a));
    const lb = layerOf.get(norm(b));
    if (!la || !lb || la === lb) continue;
    const key = `${la}>${lb}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`${ids.get(la)} ..> ${ids.get(lb)}`);
  }
  out.push("@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- deployment

/**
 * Where things run: each node (3D box) holds the parts it hosts; outside systems are their own nodes; connections
 * follow the dependencies between parts on different nodes. Anything the design forgot to host goes on an
 * "Unassigned" node, which the design checks report.
 */
export function deploymentFromSpec(spec: DesignSpec): string {
  const index = elementIndex(spec);
  const taken = new Set<string>();
  const out = ["@startuml", `title ${clean(spec.title)}: deployment`];
  const nodeOf = new Map<string, string>();
  const nodes = spec.deployment.map((d) => ({ ...d, id: safeId("N_", d.node, taken) }));
  const hosted = new Set(nodes.flatMap((n) => n.hosts.map(norm)));
  const unhosted = [...spec.components.map((c) => c.name), ...spec.dataStores.map((d) => d.name)].filter((n) => !hosted.has(norm(n)));
  if (unhosted.length) nodes.push({ node: "Unassigned", kind: "", hosts: unhosted, id: safeId("N_", "Unassigned", taken) });
  for (const n of nodes) {
    out.push(`node "${clean(n.node)}${n.kind ? ` (${clean(n.kind)})` : ""}" as ${n.id} {`);
    for (const h of n.hosts) {
      const e = index.get(norm(h));
      if (!e) continue;
      nodeOf.set(norm(h), n.id);
      out.push(e.kind.group === "store" ? `  ${e.kind.kind === "queue" ? "queue" : "database"} "${clean(e.name)}" as ${e.alias}` : `  artifact "${clean(e.name)}" as ${e.alias}`);
    }
    out.push("}");
  }
  for (const x of spec.externalSystems) {
    const id = safeId("N_", x.name, taken);
    nodeOf.set(norm(x.name), id);
    out.push(`node "${clean(x.name)}" as ${id} <<external>>`);
  }
  const seen = new Set<string>();
  for (const [a, b] of dependencies(spec)) {
    const na = nodeOf.get(norm(a));
    const nb = nodeOf.get(norm(b));
    if (!na || !nb || na === nb) continue;
    // A communication path between nodes, drawn once per pair.
    const key = [na, nb].sort().join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`${na} -- ${nb}`);
  }
  out.push("@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- composite structure

/**
 * The system as one part: its components (and stores) inside, wired by their dependencies; ports on the system's
 * edge where people and outside systems connect.
 */
export function compositeFromSpec(spec: DesignSpec): string {
  const index = elementIndex(spec);
  const out = ["@startuml", `title ${clean(spec.title)}: internal structure`, `component "${boundaryName(spec)}" as SYS {`];
  for (const c of spec.components) out.push(`  component "${clean(c.name)}" as ${index.get(norm(c.name))!.alias}`);
  for (const d of spec.dataStores) out.push(`  ${d.kind === "queue" ? "queue" : "database"} "${clean(d.name)}" as ${index.get(norm(d.name))!.alias}`);
  const deps = dependencies(spec);
  const externalNames = new Set(spec.externalSystems.map((x) => norm(x.name)));
  const usedExternals = spec.externalSystems;
  for (const x of usedExternals) out.push(`  portout "${clean(x.name)}" as PO_${index.get(norm(x.name))!.alias}`);
  const uis = spec.components.filter((c) => c.kind === "ui");
  for (const u of uis) out.push(`  portin "${clean(u.name)} entry" as PI_${index.get(norm(u.name))!.alias}`);
  out.push("}");
  for (const a of spec.actors) out.push(`actor "${clean(a.name)}" as ${index.get(norm(a.name))!.alias}`);
  for (const x of usedExternals) out.push(`cloud "${clean(x.name)}" as ${index.get(norm(x.name))!.alias}`);
  const seen = new Set<string>();
  for (const [a, b] of deps) {
    const ea = index.get(norm(a));
    const eb = index.get(norm(b));
    if (!ea || !eb) continue;
    const line = externalNames.has(norm(b)) ? `${ea.alias} --> PO_${eb.alias}` : `${ea.alias} --> ${eb.alias}`;
    if (!seen.has(line)) (seen.add(line), out.push(line));
  }
  for (const x of usedExternals) {
    const e = index.get(norm(x.name))!;
    out.push(`PO_${e.alias} --> ${e.alias}`);
  }
  // People enter through their app's port (or a port on the part that deals with them).
  const ports: string[] = [];
  for (const a of spec.actors) {
    const ui = uis.find((u) => spec.interactions.some((i) => allSteps(i).some((s) => norm(s.from) === norm(a.name) && norm(s.to) === norm(u.name))));
    const ea = index.get(norm(a.name))!;
    if (ui) {
      const eu = index.get(norm(ui.name))!;
      out.push(`${ea.alias} --> PI_${eu.alias}`, `PI_${eu.alias} --> ${eu.alias}`);
      continue;
    }
    const partner = spec.components.find((c) =>
      spec.interactions.some((i) => allSteps(i).some((s) => [norm(s.from), norm(s.to)].sort().join("|") === [norm(a.name), norm(c.name)].sort().join("|"))),
    );
    if (partner) {
      const ep = index.get(norm(partner.name))!;
      ports.push(`  port "${clean(a.name)}" as PA_${ea.alias}`);
      out.push(`${ep.alias} -- PA_${ea.alias}`, `PA_${ea.alias} -- ${ea.alias}`);
    }
  }
  // Ports belong inside the system block: insert them before its closing brace.
  out.splice(out.indexOf("}"), 0, ...ports);
  out.push("@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- timing

/** The success path through the lifecycle: from the first state, prefer the next state in declared order. */
function lifecyclePath(m: DesignSpec["stateMachines"][number]): string[] {
  const states = m.states.filter((s) => s !== "[*]");
  const order = new Map(states.map((s, n) => [norm(s), n]));
  const incoming = new Set(m.transitions.filter((t) => t.from !== "[*]").map((t) => norm(t.to)));
  const start = m.transitions.find((t) => t.from === "[*]")?.to ?? states.find((s) => !incoming.has(norm(s))) ?? states[0];
  const path: string[] = [];
  let cur: string | undefined = start;
  while (cur && cur !== "[*]" && !path.some((p) => norm(p) === norm(cur!))) {
    path.push(cur);
    const here: number = order.get(norm(cur)) ?? -1;
    const next: { to: string }[] = m.transitions.filter((t) => norm(t.from) === norm(cur!) && t.to !== "[*]");
    const forward = next.filter((t) => (order.get(norm(t.to)) ?? -1) > here).sort((a, b) => (order.get(norm(a.to)) ?? 0) - (order.get(norm(b.to)) ?? 0));
    cur = (forward[0] ?? next[0])?.to;
  }
  return path;
}

/**
 * The core entity's states over time (a robust lifeline), along its success path, with the time limit drawn as a
 * duration constraint across the whole path when the design has one.
 */
export function timingFromSpec(spec: DesignSpec): string {
  const m = spec.stateMachines[0];
  const out = ["@startuml", `title ${clean(spec.title)}: ${m ? clean(m.entity) : "entity"} over time`];
  if (!m) return [...out, "@enduml"].join("\n");
  const path = lifecyclePath(m);
  out.push(`robust "${clean(m.entity)}" as E`);
  path.forEach((st, n) => out.push(`@${n * 10}`, `E is "${clean(st).replace(/"/g, "")}"`));
  const c = spec.requirements?.constraints?.[0];
  if (c && path.length > 1) out.push(`@0 <-> @${(path.length - 1) * 10} : ${label(`${c.id} ${c.budget}`)}`);
  out.push("@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- profile

/** The stereotypes the other diagrams use, each extending the UML Component metaclass. */
export function profileFromSpec(spec: DesignSpec): string {
  const stereotypes = profileStereotypes(spec);
  const out = [
    "@startuml",
    `title ${clean(spec.title)}: UML profile`,
    `package "${boundaryName(spec)} profile" <<profile>> {`,
    `  class "Component" as MComponent <<metaclass>>`,
    ...stereotypes.map((s) => `  class "${s}" as ST_${s.replace(/[^A-Za-z0-9]/g, "")} <<stereotype>>`),
    "}",
    ...stereotypes.map((s) => `MComponent <|-- ST_${s.replace(/[^A-Za-z0-9]/g, "")} : <<extension>>`),
    "@enduml",
  ];
  return out.join("\n");
}

// ---------------------------------------------------------------- dispatch

export const OTHER_GENERATORS = {
  usecase: usecaseFromSpec,
  class: classFromSpec,
  state: stateFromSpec,
  communication: communicationFromSpec,
  activity: activityFromSpec,
  "interaction-overview": interactionOverviewFromSpec,
  package: packageFromSpec,
  deployment: deploymentFromSpec,
  "composite-structure": compositeFromSpec,
  timing: timingFromSpec,
  profile: profileFromSpec,
} as const;

/** Whether the design holds what this diagram needs; if not, the model draws it from the design instead. */
export function canDrawFromSpec(type: string, spec: DesignSpec): type is keyof typeof OTHER_GENERATORS {
  const machine = spec.stateMachines[0];
  switch (type) {
    case "usecase":
      return spec.actors.length > 0 && spec.goals.length > 0;
    case "class":
      return spec.dataEntities.length > 0;
    case "state":
    case "timing":
      return !!machine && machine.states.filter((s) => s !== "[*]").length >= 2 && machine.transitions.length > 0;
    case "communication":
    case "activity":
    case "interaction-overview":
      return drawableFlows(spec).length > 0;
    case "package":
    case "composite-structure":
      return spec.components.length > 0;
    case "deployment":
      return spec.deployment.length > 0;
    case "profile":
      return profileStereotypes(spec).length > 0;
    default:
      return false;
  }
}

const EXPLAIN: Record<keyof typeof OTHER_GENERATORS, (spec: DesignSpec) => string> = {
  usecase: (s) => `This use case diagram shows who uses ${s.title} and what they can do with it: people on the left, outside systems on the right, and each oval inside the box is one goal the system delivers.`,
  class: (s) => `This class diagram is the domain model of ${s.title}: each box is a kind of record the system keeps, with its fields, and the lines say how records relate and how many of each (e.g. "1" to "0..*").`,
  state: (s) => `This state diagram shows the lifecycle of ${s.stateMachines[0]?.entity ?? "the main record"}: rounded boxes are its stages, arrows are the events that move it on, and the filled circles mark where it starts and ends.`,
  communication: (s) => `This communication diagram shows the same main scenario of ${s.title} as the sequence diagram, drawn as a network: the numbers on the links give the order of the messages, and lettered numbers are the failure path.`,
  activity: (s) => `This activity diagram walks through the main scenario of ${s.title} step by step, with one lane per party: diamonds are decisions where it can fail, and every path ends with what the user is told.`,
  "interaction-overview": (s) => `This interaction overview shows how the flows of ${s.title} fit together: each box refers to a whole interaction, and the decisions show where the main flow can end early.`,
  package: (s) => `This package diagram groups the parts of ${s.title} into layers (folders) and shows which layer depends on which.`,
  deployment: (s) => `This deployment diagram shows where the parts of ${s.title} run: 3D boxes are machines or runtimes with the software they host, and arrows are the connections between them.`,
  "composite-structure": (s) => `This composite structure diagram shows ${s.title} as one part with its internal parts and how they are wired; the small squares on its edge are the ports where people and outside systems connect.`,
  timing: (s) => `This timing diagram shows ${s.stateMachines[0]?.entity ?? "the main record"} moving through its states over time, along the success path${s.requirements?.constraints?.length ? `, with the time limit drawn across it` : ""}.`,
  profile: (s) => `This profile diagram defines the labels (stereotypes such as «ui» or «gateway») used across the diagrams of ${s.title}, each extending the UML Component element.`,
};

export function otherExplanation(type: keyof typeof OTHER_GENERATORS, spec: DesignSpec): string {
  return EXPLAIN[type](spec);
}

