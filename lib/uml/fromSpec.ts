import type { Alternative, DesignSpec, Interaction, Step } from "@/lib/schemas";

/**
 * Component and sequence diagrams drawn from the design by code, not by the model.
 *
 * When a model draws each diagram separately, the two drift apart: participants appear that the design never
 * declared, a database becomes a queue, a reply goes to someone who never called. Generating both from the same
 * design flows makes them consistent by construction: every arrow in the component diagram is a message in a
 * flow, and every participant in the sequence diagram is a declared element of the design.
 */

export type Kind =
  | { group: "actor" }
  | { group: "component"; kind: DesignSpec["components"][number]["kind"]; iface?: string }
  | { group: "store"; kind: DesignSpec["dataStores"][number]["kind"] }
  | { group: "external" };

export const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export const clean = (s: string) => s.replace(/[\r\n]+/g, " ").replace(/"/g, "'").trim();
/** Message labels: one line, no characters that break PlantUML arrows. */
export const label = (s: string) => clean(s).replace(/;/g, ",");

export type Element = { name: string; alias: string; kind: Kind };

/** Every element the flows may use, with a unique PlantUML-safe alias. */
export function elementIndex(spec: DesignSpec): Map<string, Element> {
  const index = new Map<string, Element>();
  const taken = new Set<string>();
  const aliasFor = (name: string) => {
    let base = name.replace(/[^A-Za-z0-9_]/g, "") || "E";
    if (/^[0-9]/.test(base)) base = `E${base}`;
    let alias = base;
    for (let n = 2; taken.has(alias.toLowerCase()); n++) alias = `${base}${n}`;
    taken.add(alias.toLowerCase());
    return alias;
  };
  const add = (name: string, kind: Kind) => {
    if (!name.trim() || index.has(norm(name))) return;
    index.set(norm(name), { name, alias: aliasFor(name), kind });
  };
  for (const a of spec.actors) add(a.name, { group: "actor" });
  for (const c of spec.components) add(c.name, { group: "component", kind: c.kind, iface: c.provides.find((p) => p.trim()) });
  for (const d of spec.dataStores) add(d.name, { group: "store", kind: d.kind });
  for (const e of spec.externalSystems) add(e.name, { group: "external" });
  return index;
}

export function allSteps(i: Interaction): Step[] {
  return [...i.steps, ...(i.alternatives ?? []).flatMap((a) => a.steps)];
}

// ---------------------------------------------------------------- sequence

function sequenceDeclaration(el: Element): string {
  const name = `"${clean(el.name)}"`;
  switch (el.kind.group) {
    case "actor":
      return `actor ${name} as ${el.alias}`;
    case "external":
      return `participant ${name} as ${el.alias} <<external>>`;
    case "store":
      return el.kind.kind === "queue"
        ? `queue ${name} as ${el.alias}`
        : el.kind.kind === "database"
          ? `database ${name} as ${el.alias}`
          : `collections ${name} as ${el.alias}`;
    case "component":
      return el.kind.kind === "ui" ? `boundary ${name} as ${el.alias}` : `control ${name} as ${el.alias}`;
  }
}

/**
 * No activation bars: guidelines treat them as optional, models and renderers get them wrong most often, and a
 * clean diagram with correct messages reads better than one with misplaced bars.
 */
const activatable = (_el?: Element) => false;

type Frame = { caller: string; callee: string; reply: string; active: boolean; pre?: boolean; explicit?: boolean; fail?: string };

/**
 * Turns one flow into PlantUML lines. Synchronous calls behave like a call stack: the callee's later steps happen
 * inside the call, and its reply is drawn when control returns to a caller further down the stack (or when
 * someone not on the stack, like a queue or an external callback, starts new work).
 */
function renderFlow(flow: Interaction, index: Map<string, Element>, out: string[]) {
  const el = (n: string) => index.get(norm(n));
  const alias = (n: string) => el(n)?.alias ?? n.replace(/[^A-Za-z0-9_]/g, "");
  const starterOf = flow.steps[0]?.from ?? flow.alternatives?.[0]?.steps[0]?.from ?? "";

  const isGateway = (n: string) => {
    const k = el(n)?.kind;
    return k?.group === "component" && k.kind === "gateway";
  };
  /** A data store's one-word status answer ("cancelled", "reserved", "completed") is noise; data it returns is not. */
  const storeReply = (f: Frame) => {
    const r = meaningful(f.reply);
    return el(f.callee)?.kind.group === "store" && /^\S+$/.test(r) ? "" : r;
  };

  /** Returns from calls down to `downTo`. With an outcome, whoever started the flow (a person) is told the outcome. */
  const pop = (stack: Frame[], downTo: number, outcome?: string, finalResult?: string) => {
    const toldPeople = stack.some((f) => el(f.caller)?.kind.group === "actor");
    let told = false;
    // The answer the frame just closed above this one gave (an adapter passes its outside party's answer on).
    let inner: { from: string; text: string } | null = null;
    while (stack.length > downTo) {
      const f = stack.pop()!;
      const starter = toldPeople ? el(f.caller)?.kind.group === "actor" : stack.length === 0;
      // In a failure branch only the person who started the flow is told the outcome; the calls in between just
      // end (reusing their success replies here would print "order accepted" on a rejection path).
      // Calls opened before a failure branch never print their success reply inside it ("rejected" must not turn
      // into "accepted"); only a reply the branch itself gives is drawn.
      // ...and calls still waiting when a failure branch takes over answer with that failure ("seats unavailable"),
      // so every branch visibly starts with what caused it. At the very end of the main path, the person who
      // started the flow gets its outcome (not the model's early reply text, e.g. "selection captured").
      const text = outcome
        ? starter
          ? outcome
          : ""
        : f.pre && !f.explicit
          ? (f.fail ?? "")
          : finalResult && starter && el(f.caller)?.kind.group === "actor"
            ? finalResult
            : storeReply(f);
      // A gateway relays what its outside party answered when it adds nothing of its own ("acceptance" from the
      // seller reaches the service that asked, instead of the gateway staying silent).
      const relayed: string =
        !text && !outcome && inner && norm(inner.from) === norm(f.callee) && isGateway(f.callee) ? inner.text : text;
      if (outcome && starter) told = true;
      if (relayed) out.push(`${alias(f.callee)} --> ${alias(f.caller)} : ${label(relayed)}`);
      inner = relayed ? { from: f.caller, text: relayed } : null;
      if (f.active) out.push(`deactivate ${alias(f.callee)}`);
    }
    // The calls had already returned (the outcome arrived later, e.g. by callback): show it where the flow began.
    if (outcome && !told) out.push(`note over ${alias(starterOf)} : ${label(outcome)}`);
  };

  const step = (s: Step, stack: Frame[]) => {
    const from = norm(s.from);
    if (norm(s.to) === from) {
      out.push(`${alias(s.from)} -> ${alias(s.to)} : ${label(s.message)}`);
      return;
    }
    // A step that goes back to whoever called the sender is that call's answer, even when the model wrote it as a
    // call ("Service -> App : return results"): draw it as the reply instead of a new call plus a second reply.
    for (let i = stack.length - 1; i >= 0; i--) {
      if (norm(stack[i].callee) === from && norm(stack[i].caller) === norm(s.to)) {
        pop(stack, i + 1);
        stack[i].reply = s.message;
        stack[i].explicit = true;
        pop(stack, i);
        return;
      }
    }
    // Who holds control: return from calls until the sender is the active callee.
    let k = -1;
    for (let i = stack.length - 1; i >= 0; i--) if (norm(stack[i].callee) === from) (k = i), (i = -1);
    if (k >= 0) pop(stack, k + 1);
    else {
      let j = -1;
      for (let i = stack.length - 1; i >= 0; i--) if (norm(stack[i].caller) === from) (j = i), (i = -1);
      pop(stack, j >= 0 ? j : 0); // a caller acting again got its answers; anyone else starts new work
    }
    // Our services don't call into a user interface and wait; they push to it (a notification or an update).
    const push = el(s.from)?.kind.group === "component" && (el(s.to)?.kind as { kind?: string } | undefined)?.kind === "ui";
    const async = s.async || push;
    out.push(`${alias(s.from)} ${async ? "->>" : "->"} ${alias(s.to)} : ${label(s.message)}`);
    if (!async) {
      const active = activatable(el(s.to));
      if (active) out.push(`activate ${alias(s.to)}`);
      stack.push({ caller: s.from, callee: s.to, reply: s.async ? "" : (s.reply ?? "").trim(), active });
    }
  };

  const path = (steps: Step[], from: number, alts: Alternative[], stack: Frame[]) => {
    for (let i = from; i <= steps.length; i++) {
      const here = alts.filter((a) => a.afterStep === i);
      if (here.length) {
        const later = alts.filter((a) => a.afterStep > i);
        // If every path continues with new work started by someone not waiting on a call (an outside callback, a
        // queue), the open calls have already returned: draw those replies once, before the branches.
        const onStack = (n?: string) => !!n && stack.some((f) => norm(f.callee) === norm(n) || norm(f.caller) === norm(n));
        const nextSenders = [steps[i]?.from, ...here.map((a) => a.steps[0]?.from)];
        if (stack.length && nextSenders.every((n) => n && !onStack(n))) pop(stack, 0);
        // Failure branches first, labelled with their condition; the main path follows under "else". The model
        // reliably describes a failure in "condition", so the labels can never end up on the wrong path.
        here.forEach((alt, k) => {
          out.push(`${k === 0 ? "alt" : "else"} ${label(alt.condition) || "failure"}`);
          // Only an outside party answers with the business failure; a database or internal read never says
          // "payment declined" or "extraction fails".
          const branch = stack.map((f) => ({ ...f, pre: true, fail: el(f.callee)?.kind.group === "external" ? alt.condition : undefined }));
          for (const s of alt.steps) step(s, branch);
          // Calls made inside the branch return normally; the ones that started the flow get the branch's outcome.
          const lastPre = branch.length - [...branch].reverse().findIndex((f) => f.pre);
          pop(branch, branch.some((f) => f.pre) ? lastPre : 0);
          pop(branch, 0, shortOutcome(alt.outcome) || undefined);
        });
        // The main path's label only when no further branch follows inside it (otherwise "driver accepts" could
        // label a path that still contains "driver rejects").
        const mainLabel = label(here[0].mainCondition);
        out.push(`else ${mainLabel && !NEGATIVE.test(mainLabel) && later.length === 0 ? mainLabel : "otherwise"}`);
        const main = [...stack.map((f) => ({ ...f }))];
        path(steps, i, later, main);
        out.push("end");
        return;
      }
      if (i < steps.length) step(steps[i], stack);
    }
    const final = shortOutcome(flow.outcome ?? "");
    const before = out.length;
    pop(stack, 0, undefined, final || undefined);
    // The flow ended with a push to the person's app (the call they made had already answered): the app still shows
    // the person the result, so the scenario ends with the person, not inside our system.
    const person = el(starterOf);
    const last = steps[steps.length - 1];
    const app = last && el(last.to);
    if (final && person?.kind.group === "actor" && app?.kind.group === "component" && app.kind.kind === "ui" &&
        !out.slice(before).some((l) => l.includes(`--> ${person.alias} :`))) {
      out.push(`${app.alias} --> ${person.alias} : ${label(final)}`);
    }
  };

  const n = flow.steps.length;
  const alts = (flow.alternatives ?? [])
    .map((a) => ({ ...a, afterStep: Math.max(0, Math.min(n, Math.round(a.afterStep))) }))
    .sort((a, b) => a.afterStep - b.afterStep);
  path(flow.steps, 0, alts, []);
}

/** A main-path label that actually describes a failure (the model sometimes swaps them) is not used. */
const NEGATIVE = /\b(not|no|cannot|can't|fail|fails|failed|reject|rejects|rejected|unavailable|timeout|timed out|insufficient|breach|denied|declined|error)\b/i;

/** Replies that only say "it worked" add noise; the guidelines say not to draw obvious return values. */
const TRIVIAL_REPLY = /^(ok(ay)?|ack(nowledged)?|done|success(ful)?|stored|saved|sent|updated|recorded|received|handled|released|accepted|written|persisted|queued|published|true|void|null|none|-)\b[.!]?$/i;
/** "request sent", "rejection chosen", "status returned": an acknowledgement dressed up as a result. */
const ACK_REPLY = /^(\w+\s+){0,2}(sent|chosen|submitted|captured|returned|requested|selected|noted|stored|saved|recorded|updated|written)[.!]?$/i;
export function meaningful(reply: string): string {
  const r = reply.trim();
  return r && !TRIVIAL_REPLY.test(r) && !ACK_REPLY.test(r) ? r : "";
}

/** Outcomes become arrow labels and notes: the first clause, at most 10 words. */
export function shortOutcome(text: string): string {
  const first = text.trim().split(/[;.]|(?:,\s*|\s+)and\s+(?=(?:the\s+)?\w+\s+(?:is|are|was|were|can|gets?|receives?|sees?)\b)|,\s*(?=(?:the\s+)?\w+\s+(?:is|are|was|were|can|gets?|receives?|sees?)\b)/i)[0].trim();
  const words = first.split(/\s+/).filter(Boolean);
  return words.length > 10 ? `${words.slice(0, 10).join(" ")}…` : first;
}

/** Flows that have at least one step, the main (longest) one first. */
export function drawableFlows(spec: DesignSpec): Interaction[] {
  const flows = spec.interactions.filter((i) => i.steps.length > 0);
  const main = flows.find((f) => f.kind === "primary") ?? [...flows].sort((a, b) => b.steps.length - a.steps.length)[0];
  return main ? [main, ...flows.filter((f) => f !== main)] : [];
}

/** Left to right: people, their apps, our services, our stores, then outside parties (guideline order). */
const COLUMN: Record<string, number> = { actor: 0, ui: 1, component: 2, store: 3, external: 4 };
const column = (e: Element) => (e.kind.group === "component" && e.kind.kind === "ui" ? COLUMN.ui : COLUMN[e.kind.group]);

/**
 * The sequence diagram shows ONE scenario: the primary flow with its failure branches. One diagram per scenario,
 * few participants, is what keeps it readable; other flows still shape the component diagram.
 */
export function sequenceFromSpec(spec: DesignSpec): string {
  const index = elementIndex(spec);
  const flow = drawableFlows(spec)[0];
  const order: Element[] = [];
  const seen = new Set<string>();
  for (const s of flow ? allSteps(flow) : []) {
    for (const n of [s.from, s.to]) {
      const e = index.get(norm(n));
      if (e && !seen.has(e.alias)) (seen.add(e.alias), order.push(e));
    }
  }
  // Anything a flow names that the design never declared is still declared (never left for PlantUML to invent).
  for (const s of flow ? allSteps(flow) : []) {
    for (const n of [s.from, s.to]) {
      if (index.get(norm(n))) continue;
      const alias = `X_${n.replace(/[^A-Za-z0-9_]/g, "") || "unknown"}`;
      const e: Element = { name: n, alias, kind: { group: "external" } };
      index.set(norm(n), e);
      if (!seen.has(alias)) (seen.add(alias), order.push(e));
    }
  }
  const sorted = order.map((e, i) => ({ e, i })).sort((a, b) => column(a.e) - column(b.e) || a.i - b.i).map((x) => x.e);
  const out = [
    "@startuml",
    `title ${clean(spec.title)}: ${flow ? label(flow.name) : "main flow"}`,
    "autonumber",
    "hide footbox",
    ...sorted.map(sequenceDeclaration),
  ];
  // Time limits are part of the scenario: show each one up front so the promise is visible, not just prose.
  // What happens when a limit is missed is part of the promise too.
  const constraints = (spec.requirements?.constraints ?? []).filter((c) => c.startsAt && c.endsAt);
  for (const c of constraints) {
    const breach = (c.onBreach ?? "").trim();
    const ifMissed = breach ? `\\n${wrap(`If missed: ${label(breach)}`, 110).join("\\n")}` : "";
    out.push(`note across : ${label(`${c.id}: ${c.budget}, from ${c.startsAt} to ${c.endsAt}`)}${ifMissed}`);
  }
  if (flow) renderFlow(flow, index, out);
  // A limit handled by another flow (a deadline watcher) is referenced at the end, so the breach path is visible.
  if (flow) {
    const drawn = sorted.filter((e) => e.kind.group !== "actor");
    for (const c of constraints) {
      // Only a flow that is clearly about this limit: it delivers it, it delivers a goal stating the same budget
      // ("Enforce the 2 hours response SLA"), or it is a scheduled deadline job (never an unrelated nightly task).
      const budget = norm(c.budget);
      const aboutLimit = (f: Interaction) =>
        (f.satisfies ?? []).some(
          (g) => norm(g) === norm(c.id) || (!!budget && spec.goals.some((x) => norm(x.id) === norm(g) && norm(x.description).includes(budget))),
        ) || (f.kind === "scheduled" && /deadline|overdue|sla|timeout|expir|breach|late/i.test(f.name));
      const watcher = drawableFlows(spec).find((f) => f !== flow && aboutLimit(f));
      if (!watcher) continue;
      const inBoth = drawn.filter((e) => allSteps(watcher).some((st) => norm(st.from) === norm(e.name) || norm(st.to) === norm(e.name)));
      const over = (inBoth.length ? inBoth : drawn.slice(0, 1)).map((e) => e.alias);
      if (over.length) out.push(`ref over ${over.join(", ")} : ${label(watcher.name)} (${c.id}: when the limit is missed)`);
    }
  }
  out.push("@enduml");
  return out.join("\n");
}

// ---------------------------------------------------------------- component

type Edge = { from: string; to: string; kind: "uses" | "publishes" | "delivers" | "calls" | "callback"; messages: string[] };

export function componentFromSpec(spec: DesignSpec): string {
  const index = elementIndex(spec);
  const el = (n: string) => index.get(norm(n));
  const edges = new Map<string, Edge>();
  const usedIfaces = new Map<string, Element>(); // interface alias -> provider
  const linked = new Set<string>();

  const target = (e: Element) => {
    if (e.kind.group === "component" && e.kind.iface) {
      const ia = `I_${e.alias}`;
      usedIfaces.set(ia, e);
      return ia;
    }
    return e.alias;
  };
  const addEdge = (from: Element, to: string, kind: Edge["kind"], message: string) => {
    const key = `${from.alias}>${to}`;
    const edge = edges.get(key) ?? { from: from.alias, to, kind, messages: [] };
    const m = label(message);
    if (m && !edge.messages.includes(m)) edge.messages.push(m);
    edges.set(key, edge);
    linked.add(from.alias);
  };

  // Only lasting dependencies: a step that answers an earlier call (B back to A after A called B) is a reply, not a
  // dependency of B on A, and our parts never depend on a user interface (they answer or push to it).
  const isReply = (s: Step, called: Set<string>) => called.has(`${norm(s.to)}>${norm(s.from)}`);
  const dependencies = (steps: Step[], called: Set<string>) => {
    for (const s of steps) {
      // A callback from an outside party or a queue starts new work: earlier calls have returned by then, so a
      // later step back to their caller is a new request (e.g. forwarding a callback), not a reply.
      const g = el(s.from)?.kind;
      if (s.async && (g?.group === "external" || (g?.group === "store" && g.kind === "queue"))) called.clear();
      const reply = isReply(s, called);
      if (!s.async) called.add(`${norm(s.from)}>${norm(s.to)}`);
      if (!reply) edge(s);
    }
  };
  const edge = (s: Step) => {
    const a = el(s.from);
    const b = el(s.to);
    if (!a || !b || a === b) return;
    const A = a.kind.group;
    const B = b.kind.group;
    if (A === "store" && a.kind.group === "store" && a.kind.kind === "queue" && B === "component") {
      addEdge(a, target(b), "delivers", s.message);
    } else if (A === "store") {
      return; // stores never call
    } else if (B === "component" && b.kind.group === "component" && b.kind.kind === "ui" && A !== "actor") {
      return; // pushes and answers to a UI are not dependencies
    } else if (A === "external" && B === "component") {
      addEdge(a, target(b), "callback", s.message);
    } else if (B === "store" && b.kind.group === "store" && b.kind.kind === "queue") {
      addEdge(a, b.alias, "publishes", s.message);
    } else if (B === "component") {
      addEdge(a, target(b), "uses", s.message);
    } else {
      // To a store, an outside party (also between outside parties, so every party in the flows is shown),
      // or a person (an assignment or notification).
      addEdge(a, b.alias, "calls", s.message);
    }
    linked.add(b.alias);
  };
  for (const flow of spec.interactions) {
    dependencies(flow.steps, new Set());
    for (const alt of flow.alternatives ?? []) {
      const called = new Set<string>();
      for (const s of flow.steps.slice(0, Math.max(0, alt.afterStep))) if (!s.async) called.add(`${norm(s.from)}>${norm(s.to)}`);
      dependencies(alt.steps, called);
    }
  }

  // An interface circle helps only where several parts use the same service; with a single user, a plain labelled
  // dependency reads better (fewer circles, fewer crossing lines).
  for (const [ia, provider] of [...usedIfaces]) {
    const consumers = new Set([...edges.values()].filter((e) => e.to === ia).map((e) => e.from));
    if (consumers.size >= 2) continue;
    usedIfaces.delete(ia);
    for (const [key, e] of [...edges]) {
      if (e.to !== ia) continue;
      edges.delete(key);
      const k2 = `${e.from}>${provider.alias}`;
      edges.set(k2, { ...e, to: provider.alias, messages: [...(edges.get(k2)?.messages ?? []), ...e.messages] });
    }
    linked.add(provider.alias);
  }
  const ifaceName = new Map([...usedIfaces].map(([ia, e]) => [ia, e.kind.group === "component" ? e.kind.iface! : ia]));
  const decl = (e: Element) => {
    const name = `"${clean(e.name)}"`;
    if (e.kind.group === "component") {
      const st = e.kind.kind === "service" || e.kind.kind === "library" ? "" : ` <<${e.kind.kind}>>`;
      return `[${clean(e.name)}]${st} as ${e.alias}`;
    }
    if (e.kind.group === "actor") return `actor ${name} as ${e.alias}`;
    if (e.kind.group === "external") return `cloud ${name} as ${e.alias}`;
    return e.kind.kind === "queue"
      ? `queue ${name} as ${e.alias}`
      : e.kind.kind === "database"
        ? `database ${name} as ${e.alias}`
        : `storage ${name} as ${e.alias}`;
  };

  const all = [...index.values()];
  // Only draw what the flows use: an element no flow touches is reported by the design checks instead.
  const shown = (e: Element) => linked.has(e.alias) || [...usedIfaces.values()].includes(e);
  const comps = all.filter((e) => e.kind.group === "component" && shown(e));
  const stores = all.filter((e) => e.kind.group === "store" && shown(e));
  const boundary = boundaryName(spec);

  const out = ["@startuml", `title ${clean(spec.title)}: components`];
  for (const e of all.filter((x) => x.kind.group === "actor" && shown(x))) out.push(decl(e));
  out.push(`package "${boundary}" {`);
  for (const e of comps) out.push(`  ${decl(e)}`);
  for (const [ia] of usedIfaces) out.push(`  () "${clean(ifaceName.get(ia)!)}" as ${ia}`);
  for (const e of stores) out.push(`  ${decl(e)}`);
  out.push("}");
  for (const e of all.filter((x) => x.kind.group === "external" && shown(x))) out.push(decl(e));
  for (const [ia, provider] of usedIfaces) out.push(`${provider.alias} - ${ia}`);
  for (const e of edges.values()) {
    const text = shortLabel(e.messages[0] ?? "");
    // Dashed arrows are dependencies on our own parts (through an interface or directly); solid ones reach stores,
    // queues and outside parties.
    const toComponent = usedIfaces.has(e.to) || [...index.values()].some((x) => x.alias === e.to && x.kind.group === "component");
    const arrow = toComponent && e.kind !== "delivers" ? "..>" : "-->";
    const verb = e.kind === "publishes" ? "publishes" : e.kind === "delivers" ? "delivers" : e.kind === "callback" ? "callback" : "";
    const lbl = [verb, text].filter(Boolean).join(": ");
    out.push(`${e.from} ${arrow} ${e.to}${lbl ? ` : ${lbl}` : ""}`);
  }
  out.push("@enduml");
  return out.join("\n");
}

/** Splits text into lines of at most `width` characters at spaces (for multi-line notes). */
export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) (lines.push(line), (line = word));
    else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

/** Arrow labels on the component diagram: a few words saying what the dependency is for. */
export function shortLabel(message: string): string {
  // The first clause, without arguments or trailing details, at most 4 words: "Validate item availability,
  // merchant coverage…" becomes "Validate item availability".
  const clause = message.replace(/\(.*?\)/g, "").split(/[,;:.]| and | for | with | because | so that /i)[0];
  return clause.trim().split(/\s+/).filter(Boolean).slice(0, 4).join(" ");
}

/** A short name for our system boundary that never repeats the title (the lint flags that). */
export function boundaryName(spec: DesignSpec): string {
  const words = clean(spec.title).split(/\s+/).filter(Boolean);
  const short = words.slice(0, 3).join(" ");
  return `${short || "Our"} system`;
}

// ---------------------------------------------------------------- explanations

export function codeDrawnExplanation(type: "component" | "sequence", spec: DesignSpec): string {
  const flows = drawableFlows(spec);
  if (type === "sequence") {
    const main = flows[0]?.name ?? "the main flow";
    return `This sequence diagram follows the main scenario of ${spec.title}, "${main}", from the user's action to the result, with the failures that change the outcome in "alt" boxes. Solid arrows are calls that wait for an answer, open arrows are messages nobody waits for, and dashed arrows are the answers that matter.`;
  }
  const comps = spec.components.slice(0, 2).map((c) => c.name).join(" and ");
  return `This component diagram shows the parts of ${spec.title} (such as ${comps}) inside the system boundary, with data stores, and the outside systems around it. Every arrow is a lasting dependency taken from the flows (answers and updates sent back are not drawn): dotted arrows into a circle mean "uses this interface", and each label says what the dependency is for.`;
}
