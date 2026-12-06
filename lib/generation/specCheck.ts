import type { DesignSpec, Interaction, Step } from "@/lib/schemas";

/** Every step of a flow, including the steps of its alternative outcomes. */
export function flowSteps(i: Interaction): Step[] {
  return [...i.steps, ...(i.alternatives ?? []).flatMap((a) => a.steps)];
}

/** Names that can take part in interactions: actors, external systems, components and data stores. */
export function participantNames(spec: DesignSpec): string[] {
  return [
    ...spec.actors.map((a) => a.name),
    ...spec.externalSystems.map((e) => e.name),
    ...spec.components.map((c) => c.name),
    ...spec.dataStores.map((d) => d.name),
  ];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Deterministic completeness and consistency checks on the design spec.
 * Returns a list of human-readable issues; an empty list means the spec is consistent.
 */
export function checkSpec(spec: DesignSpec, prompt = ""): string[] {
  const issues: string[] = [];
  const participants = participantNames(spec);
  const known = new Set(participants.map(norm));
  const entities = new Set(spec.dataEntities.map((e) => norm(e.name)));

  // Unique names.
  const seen = new Map<string, number>();
  for (const n of participants) seen.set(norm(n), (seen.get(norm(n)) ?? 0) + 1);
  for (const [n, count] of seen) if (count > 1) issues.push(`The name "${n}" is used for more than one element.`);

  if (spec.components.length < 3) issues.push("The design needs at least 3 components.");
  // Readability: an architecture-level design, not a detailed one (more boxes and flows make unreadable diagrams).
  if (spec.components.length > 10) {
    issues.push(`The design has ${spec.components.length} components; keep it at 5 to 9 architecture-level parts. Merge parts with overlapping jobs and remove ones the request doesn't need.`);
  }
  if (spec.interactions.length > 4) {
    issues.push(`The design has ${spec.interactions.length} flows; keep the primary flow plus at most 2 others. Remove flows the request doesn't need.`);
  }
  if (spec.dataEntities.length > 0 && spec.dataStores.length === 0) {
    issues.push("There are data entities but no data store that holds them.");
  }

  // Every goal must be delivered by known elements.
  for (const g of spec.goals) {
    if (g.coveredBy.length === 0) issues.push(`Goal ${g.id} ("${g.description}") is not covered by any element.`);
    for (const n of g.coveredBy) if (!known.has(norm(n))) issues.push(`Goal ${g.id} references unknown element "${n}".`);
  }

  // Interactions must use known participants, and every component must take part in one.
  const used = new Set<string>();
  for (const i of spec.interactions) {
    for (const s of flowSteps(i)) {
      for (const n of [s.from, s.to]) {
        if (!known.has(norm(n))) issues.push(`Interaction "${i.name}" uses unknown participant "${n}".`);
        used.add(norm(n));
      }
    }
  }
  if (spec.interactions.length === 0) issues.push("The design has no interactions (message flows).");
  for (const c of spec.components) {
    if (!used.has(norm(c.name))) issues.push(`Component "${c.name}" never appears in any interaction, so nothing connects to it.`);
  }

  // Every data store and external system must be read or written somewhere, or it is decoration.
  for (const x of [...spec.dataStores, ...spec.externalSystems]) {
    if (!used.has(norm(x.name))) issues.push(`"${x.name}" never appears in any interaction. Add the step that reads or writes it, or remove it.`);
  }

  // A UI reads and writes through a service interface, never straight into storage or third parties.
  const uis = new Set(spec.components.filter((c) => c.kind === "ui").map((c) => norm(c.name)));
  const backends = new Set([...spec.externalSystems, ...spec.dataStores].map((x) => norm(x.name)));
  for (const i of spec.interactions) {
    for (const s of flowSteps(i)) {
      if (uis.has(norm(s.from)) && backends.has(norm(s.to))) {
        issues.push(`UI "${s.from}" talks to "${s.to}" directly ("${s.message}"). Route it through a service the UI calls.`);
      }
    }
  }

  issues.push(...requirementIssues(spec));
  issues.push(...flowIssues(spec));
  void prompt;

  // Schedulers only trigger work; they must not talk to external systems or data stores directly.
  const schedulers = new Set(spec.components.filter((c) => c.kind === "scheduler").map((c) => norm(c.name)));
  const outside = new Set([...spec.externalSystems, ...spec.dataStores.filter((d) => d.kind !== "queue")].map((x) => norm(x.name)));
  for (const i of spec.interactions) {
    for (const s of flowSteps(i)) {
      if (schedulers.has(norm(s.from)) && outside.has(norm(s.to))) {
        issues.push(`Scheduler "${s.from}" talks to "${s.to}" directly ("${s.message}"). A scheduler should only trigger a worker or enqueue a job; move this step to a worker.`);
      }
    }
  }

  // Every required interface must be provided by some component (or be an external system / data store).
  const provided = new Set(spec.components.flatMap((c) => c.provides.map(norm)));
  for (const c of spec.components) {
    for (const r of c.requires) {
      if (!provided.has(norm(r)) && !known.has(norm(r))) {
        issues.push(`Component "${c.name}" requires "${r}", but no component provides it and it is not an external system or data store.`);
      }
    }
  }

  // Data stores and relations must point to known entities.
  for (const d of spec.dataStores) {
    for (const h of d.holds) if (!entities.has(norm(h))) issues.push(`Data store "${d.name}" holds unknown entity "${h}".`);
  }
  for (const e of spec.dataEntities) {
    for (const r of e.relations) if (!entities.has(norm(r.target))) issues.push(`Entity "${e.name}" relates to unknown entity "${r.target}".`);
  }

  // Deployment must host known components or data stores.
  for (const d of spec.deployment) {
    for (const h of d.hosts) if (!known.has(norm(h))) issues.push(`Deployment node "${d.node}" hosts unknown element "${h}".`);
  }
  // When the design says where things run, every component and data store runs somewhere.
  if (spec.deployment.length) {
    const hosted = new Set(spec.deployment.flatMap((d) => d.hosts.map(norm)));
    const unhosted = [...spec.components.map((c) => c.name), ...spec.dataStores.map((d) => d.name)].filter((n) => !hosted.has(norm(n)));
    if (unhosted.length) issues.push(`Deployment hosts nowhere: ${unhosted.join(", ")}. Put each on a node.`);
  }

  // State machine transitions must use declared states.
  for (const m of spec.stateMachines) {
    const states = new Set(m.states.map(norm));
    for (const t of m.transitions) {
      for (const s of [t.from, t.to]) {
        if (!states.has(norm(s)) && s !== "[*]") issues.push(`State machine "${m.entity}" uses undeclared state "${s}".`);
      }
    }
    // One start, every state reachable from it, and at least one way to finish.
    const real = m.states.filter((st) => st !== "[*]");
    if (real.length < 2 || !m.transitions.length) continue;
    const incoming = new Set(m.transitions.filter((t) => t.from !== "[*]").map((t) => norm(t.to)));
    const starts = m.transitions.filter((t) => t.from === "[*]").map((t) => t.to);
    // Same start the state diagram draws: the explicit one, else the first state nothing enters, else the first.
    const start = starts[0] ?? real.find((st) => !incoming.has(norm(st))) ?? real[0];
    const reached = new Set([norm(start)]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const t of m.transitions) {
        if (t.to !== "[*]" && reached.has(norm(t.from)) && !reached.has(norm(t.to))) (reached.add(norm(t.to)), (grew = true));
      }
    }
    const unreachable = real.filter((st) => !reached.has(norm(st)));
    if (unreachable.length) issues.push(`State machine "${m.entity}": no transition reaches ${unreachable.join(", ")} from the start "${start}".`);
    const outgoing = new Set(m.transitions.map((t) => norm(t.from)));
    const hasEnd = m.transitions.some((t) => t.to === "[*]") || real.some((st) => !outgoing.has(norm(st)));
    if (!hasEnd) issues.push(`State machine "${m.entity}" never ends: give it a final state (e.g. completed, cancelled).`);
  }

  return [...new Set(issues)].slice(0, 30);
}

// ---- Requirements: every requirement is delivered by a flow ----

function requirementIssues(spec: DesignSpec): string[] {
  const req = spec.requirements;
  if (!req) return [];
  const issues: string[] = [];
  const invariants = req.invariants ?? [];
  // Flows may point at goals (G1…) or at requirement ids (F1, C1, I1…): both are valid targets.
  const ids = new Map<string, unknown>([...spec.goals, ...(req.functional ?? []), ...(req.constraints ?? []), ...invariants].map((r) => [norm(r.id), r]));
  const satisfied = new Map<string, Interaction[]>();
  for (const i of spec.interactions) {
    for (const id of i.satisfies ?? []) {
      if (!ids.has(norm(id))) issues.push(`Flow "${i.name}" says it satisfies "${id}", but no requirement has that id.`);
      satisfied.set(norm(id), [...(satisfied.get(norm(id)) ?? []), i]);
    }
  }
  for (const r of req.functional ?? []) {
    if (!satisfied.has(norm(r.id))) issues.push(`Requirement ${r.id} ("${r.description}") has no flow that delivers it. Add a flow for it and list ${r.id} in its "satisfies".`);
  }
  for (const inv of invariants) {
    if (!satisfied.has(norm(inv.id))) issues.push(`Invariant ${inv.id} ("${inv.rule}") is not enforced by any flow. Add the step that enforces it (a check, a hold/undo path, a uniqueness or idempotency check) and list ${inv.id} in that flow's "satisfies".`);
  }
  // Essentials: every element the design says it cannot work without is declared and takes part in a flow.
  const declared = new Set(participantNames(spec).map(norm));
  const inFlows = new Set(spec.interactions.flatMap(flowSteps).flatMap((s) => [norm(s.from), norm(s.to)]));
  for (const e of req.essentials ?? []) {
    if (!declared.has(norm(e))) issues.push(`Essential "${e}" is not declared. Declare it (actor, external system, component or data store) and use it in the primary flow, or remove it from essentials.`);
    else if (!inFlows.has(norm(e))) issues.push(`Essential "${e}" is declared but never takes part in a flow. Add the steps where it does its job.`);
  }
  const primary = spec.interactions.find((i) => i.kind === "primary") ?? [...spec.interactions].sort((a, b) => b.steps.length - a.steps.length)[0];
  if (primary && primary.steps.length > 3 && !(primary.alternatives ?? []).length) {
    issues.push(`The primary flow "${primary.name}" has no failure branch. Add the one failure that most changes the outcome (e.g. rejected, unavailable, failed), starting with that failure's answer and ending by telling the user.`);
  }
  const kinds = spec.interactions.filter((i) => i.kind);
  if (kinds.length && kinds.filter((i) => i.kind === "primary").length !== 1) {
    issues.push(`Exactly one flow must be the primary (main success) flow; found ${kinds.filter((i) => i.kind === "primary").length}.`);
  }
  for (const c of req.constraints ?? []) {
    const flows = satisfied.get(norm(c.id)) ?? [];
    if (!flows.length) {
      issues.push(`Constraint ${c.id} ("${c.description}", ${c.startsAt} → ${c.endsAt}) has no flow that enforces it. Add the steps that track it and the breach handling ("${c.onBreach}"), and list ${c.id} in that flow's "satisfies".`);
    } else if (!flows.some((f) => (f.alternatives ?? []).length > 0)) {
      issues.push(`Constraint ${c.id} ("${c.description}") has no breach path: none of its flows (${flows.map((f) => f.name).join(", ")}) has an alternative for when the limit is about to be exceeded ("${c.onBreach}").`);
    }
  }
  return issues;
}

// ---- Flow mechanics: who may send what, queues, branches ----

function flowIssues(spec: DesignSpec): string[] {
  const issues: string[] = [];
  const stores = new Set(spec.dataStores.filter((d) => d.kind !== "queue").map((d) => norm(d.name)));
  const actors = new Set(spec.actors.map((a) => norm(a.name)));
  const externals = new Set(spec.externalSystems.map((e) => norm(e.name)));
  const comps = new Map(spec.components.map((c) => [norm(c.name), c]));
  const uiNames = new Set(spec.components.filter((c) => c.kind === "ui").map((c) => norm(c.name)));

  for (const q of spec.dataStores.filter((d) => d.kind === "queue")) {
    const steps = spec.interactions.flatMap(flowSteps);
    const produced = steps.some((s) => norm(s.to) === norm(q.name));
    const consumers = steps.filter((s) => norm(s.from) === norm(q.name)).map((s) => s.to);
    if (!produced) issues.push(`Queue "${q.name}" has no producer: no step publishes to it.`);
    if (!consumers.length) issues.push(`Queue "${q.name}" has no consumer: add a step "${q.name}" ->> <worker> that delivers its messages.`);
    for (const c of consumers) {
      if (!comps.has(norm(c))) issues.push(`Queue "${q.name}" delivers to "${c}", which is not one of our components. A queue is consumed by a worker or service.`);
    }
  }

  // A gateway is our adapter to an outside party: one that never talks to an outside party adapts nothing.
  const allSteps = spec.interactions.flatMap(flowSteps);
  for (const g of spec.components.filter((c) => c.kind === "gateway")) {
    const talks = allSteps.some((s) => (norm(s.from) === norm(g.name) && externals.has(norm(s.to))) || (norm(s.to) === norm(g.name) && externals.has(norm(s.from))));
    if (!talks) issues.push(`Gateway "${g.name}" never talks to an outside party. Route its messages through the gateway of the party they are for (one gateway per outside party), or remove it.`);
  }

  for (const i of spec.interactions) {
    // A sender must have been called or triggered earlier in the flow (the first step starts the flow).
    const reached = new Set<string>();
    const walk = (steps: Step[], label: string) => {
      steps.forEach((s, n) => {
        const from = norm(s.from);
        if (stores.has(from)) {
          issues.push(`In "${i.name}"${label}, data store "${s.from}" sends "${s.message}". Stores never send messages; the service that read the data sends it.`);
        } else if (n + reached.size > 0 && !reached.has(from) && comps.has(from) && comps.get(from)!.kind !== "scheduler") {
          issues.push(`In "${i.name}"${label}, ${s.from} sends "${s.message}" but nothing called or triggered ${s.from} earlier in this flow. Add the step that triggers it, or remove this step.`);
        } else if (n + reached.size > 0 && !reached.has(from) && externals.has(from)) {
          // An outside party answers or calls back only after we contacted it in this flow.
          issues.push(`In "${i.name}"${label}, ${s.from} sends "${s.message}" before anything in this flow contacted ${s.from}. Send the request to ${s.from} first, or start the branch after it.`);
        } else if (n + reached.size > 0 && !reached.has(from) && actors.has(from) && !uiNames.has(norm(s.to))) {
          // A person may open an app on their own, but anything else they do mid-flow (pick up, hand over, approve)
          // needs something to have reached them first (an assignment, a notification).
          issues.push(`In "${i.name}"${label}, ${s.from} does "${s.message}" but nothing reached ${s.from} earlier in this flow. Add the step that tells ${s.from} what to do (e.g. an assignment or notification), or remove this step.`);
        }
        if ((actors.has(from) || externals.has(from)) && stores.has(norm(s.to))) {
          issues.push(`In "${i.name}", ${s.from} touches data store "${s.to}" directly. Only our services, workers and gateways read or write stores.`);
        }
        reached.add(from);
        reached.add(norm(s.to));
      });
    };
    const alts = i.alternatives ?? [];
    walk(i.steps, "");
    for (const a of alts) {
      if (a.afterStep < 0 || a.afterStep > i.steps.length) {
        issues.push(`In "${i.name}", an alternative ("${a.condition}") branches after step ${a.afterStep}, but the flow has ${i.steps.length} steps.`);
      }
      if (!a.condition.trim()) issues.push(`In "${i.name}", an alternative has no condition.`);
      // Everyone reached before the branch point may act in the branch.
      const before = new Set(i.steps.slice(0, Math.max(0, a.afterStep)).flatMap((s) => [norm(s.from), norm(s.to)]));
      const saved = new Set(reached);
      reached.clear();
      before.forEach((x) => reached.add(x));
      if (!before.size && a.steps.length) reached.add(norm(a.steps[0].from));
      walk(a.steps, ` (when ${a.condition})`);
      reached.clear();
      saved.forEach((x) => reached.add(x));
    }
  }
  return issues;
}

/**
 * Removes parts no flow uses (components, data stores, external systems), unless the design lists them as
 * essential. An unused element is decoration: it confuses the diagrams and would only be "fixed" by inventing a
 * step for it. People (actors) are kept, since use case diagrams show them even without a flow.
 */
export function pruneUnused(input: DesignSpec): { spec: DesignSpec; notes: string[] } {
  const used = new Set(input.interactions.flatMap(flowSteps).flatMap((s) => [norm(s.from), norm(s.to)]));
  const essential = new Set((input.requirements?.essentials ?? []).map(norm));
  // Infrastructure (caches, queues, workers, schedulers…) earns its place only by being used, even when listed as
  // essential; unused essential parties and services stay, so the checks ask for the steps where they do their job.
  const infra = new Set([
    ...input.dataStores.filter((d) => d.kind !== "database").map((d) => norm(d.name)),
    ...input.components.filter((c) => c.kind === "worker" || c.kind === "scheduler" || c.kind === "library").map((c) => norm(c.name)),
  ]);
  const keep = (n: string) => used.has(norm(n)) || (essential.has(norm(n)) && !infra.has(norm(n)));
  const removed = [...input.components, ...input.dataStores, ...input.externalSystems].map((x) => x.name).filter((n) => !keep(n));
  if (!removed.length || input.interactions.length === 0) return { spec: input, notes: [] };
  const gone = new Set(removed.map(norm));
  const spec = structuredClone(input);
  spec.components = spec.components.filter((c) => !gone.has(norm(c.name)));
  spec.dataStores = spec.dataStores.filter((d) => !gone.has(norm(d.name)));
  spec.externalSystems = spec.externalSystems.filter((e) => !gone.has(norm(e.name)));
  for (const g of spec.goals) g.coveredBy = g.coveredBy.filter((n) => !gone.has(norm(n)));
  for (const d of spec.deployment) d.hosts = d.hosts.filter((h) => !gone.has(norm(h)));
  if (spec.requirements) spec.requirements.essentials = (spec.requirements.essentials ?? []).filter((e) => !gone.has(norm(e)));
  return { spec, notes: [`Removed ${removed.join(", ")}: no flow uses ${removed.length > 1 ? "them" : "it"}.`] };
}

/**
 * Free, deterministic corrections to the flows (no model call): data store reads/writes are calls, queue messages
 * are asynchronous, async messages carry no reply, and each component's `requires` is recomputed from the
 * messages it actually sends, so the component diagram and the flows can never disagree.
 */
/** A reply worth passing on: not empty, not a bare acknowledgement. */
function meaningfulReply(reply: string | undefined): string {
  const r = (reply ?? "").trim();
  return /^(ok|ack|done|success|true|200)?$/i.test(r) ? "" : r;
}

export function normalizeFlows(input: DesignSpec): { spec: DesignSpec; notes: string[] } {
  const spec = structuredClone(input);
  const notes = new Set<string>();
  // One name, one element: a data store also listed as a component is a data store (drawn as a database).
  const storeNames = new Set(spec.dataStores.map((d) => norm(d.name)));
  const dupes = spec.components.filter((c) => storeNames.has(norm(c.name)));
  if (dupes.length) {
    spec.components = spec.components.filter((c) => !storeNames.has(norm(c.name)));
    notes.add(`${dupes.map((c) => c.name).join(", ")} ${dupes.length > 1 ? "are data stores" : "is a data store"}, not ${dupes.length > 1 ? "components" : "a component"}.`);
  }
  const kindOf = new Map(spec.dataStores.map((d) => [norm(d.name), d.kind]));
  const fix = (s: Step) => {
    const to = kindOf.get(norm(s.to));
    const from = kindOf.get(norm(s.from));
    if (to && to !== "queue" && s.async) {
      s.async = false;
      notes.add(`Reads and writes to ${s.to} are drawn as calls, not async messages.`);
    }
    if ((to === "queue" || from === "queue") && !s.async) s.async = true;
    if (s.async && s.reply) s.reply = "";
    s.reply ??= "";
  };
  // A name that differs from a declared one only by plural, case, spaces or punctuation ("Customer" vs
  // "Customers") is the same element: use the declared spelling so diagrams never invent a stray participant.
  const loose = (n: string) => norm(n).replace(/(es|s)$/, "");
  const declared = new Map(participantNames(spec).map((n) => [loose(n), n]));
  const resolve = (n: string) => {
    if (participantNames(spec).some((d) => norm(d) === norm(n))) return n;
    const match = declared.get(loose(n));
    if (match) notes.add(`"${n}" in the flows is the declared "${match}".`);
    return match ?? n;
  };
  for (const i of spec.interactions) {
    i.satisfies ??= [];
    i.alternatives ??= [];
    for (const st of flowSteps(i)) {
      st.from = resolve(st.from);
      st.to = resolve(st.to);
    }
    flowSteps(i).forEach(fix);
    // A failure replaces an answer, it doesn't follow it: if a branch opens with a message from P to Q and the main
    // path just before the branch point already has P's answer to Q, the branch starts before that answer.
    for (const a of i.alternatives) {
      const opener = a.steps[0];
      if (!opener) continue;
      const isAnswer = (k: number) =>
        i.steps.slice(0, k).some((c) => !c.async && norm(c.from) === norm(i.steps[k].to) && norm(c.to) === norm(i.steps[k].from));
      for (let k = Math.min(a.afterStep, i.steps.length) - 1; k >= 0 && isAnswer(k); k--) {
        if (norm(i.steps[k].from) === norm(opener.from) && norm(i.steps[k].to) === norm(opener.to)) {
          a.afterStep = k;
          notes.add(`In "${i.name}", the "${a.condition}" branch now replaces ${opener.from}'s answer instead of following it.`);
          break;
        }
      }
    }
    // A response can't come before its request: if a branch opens with a message from a party the main path only
    // contacts later (a rejection before the order was sent), move the branch point to just after that contact.
    for (const a of i.alternatives) {
      const opener = a.steps[0]?.from;
      if (!opener) continue;
      const contactedBefore = i.steps.slice(0, Math.max(0, a.afterStep)).some((s) => norm(s.to) === norm(opener) || norm(s.from) === norm(opener));
      if (contactedBefore || norm(i.steps[0]?.from ?? "") === norm(opener)) continue;
      const contact = i.steps.findIndex((s, n) => n >= a.afterStep && norm(s.to) === norm(opener));
      if (contact >= 0) {
        a.afterStep = contact + 1;
        notes.add(`In "${i.name}", the "${a.condition}" branch now starts after ${opener} is contacted.`);
      }
    }
    const answers = (steps: Step[], k: number) =>
      steps.slice(0, k).some((c) => !c.async && norm(c.from) === norm(steps[k].to) && norm(c.to) === norm(steps[k].from));
    // Work done on data comes after the data arrives: a self-step placed between a request and its answer moves
    // after the answer ("read document", "extract", "document read" becomes read, document read, extract).
    for (const steps of [i.steps, ...i.alternatives.map((a) => a.steps)]) {
      for (let k = 1; k + 1 < steps.length; k++) {
        const self = steps[k];
        const next = steps[k + 1];
        if (norm(self.from) === norm(self.to) && norm(next.to) === norm(self.from) && answers(steps, k + 1)) {
          [steps[k], steps[k + 1]] = [next, self];
        }
      }
    }
    for (const a of i.alternatives) {
      const opener = a.steps[0];
      if (!opener) continue;
      // Two alternative requests ("accept" in the main path, "reject" in the branch, from the same sender to the
      // same receiver): the paths split before the request, together with the person's action that led to it.
      const prev = i.steps[a.afterStep - 1];
      let alternativeRequest = false;
      if (prev && !answers(i.steps, a.afterStep - 1) && !answers(a.steps, 0) && norm(prev.from) === norm(opener.from) && norm(prev.to) === norm(opener.to)) {
        alternativeRequest = true;
        a.afterStep -= 1;
        const trigger = i.steps[a.afterStep - 1];
        if (trigger && norm(trigger.to) === norm(opener.from) && spec.actors.some((x) => norm(x.name) === norm(trigger.from))) a.afterStep -= 1;
        notes.add(`In "${i.name}", "${a.condition}" is now an alternative to "${prev.message}".`);
      }
      // A branch that opens by repeating a request the main path makes later ("reject reserve" vs "reserve seats",
      // "reject charge" vs "charge card") is really a different answer to that request: split after the request
      // and drop the duplicate, so the branch starts with the answer.
      const opener2 = a.steps[0];
      const outsideParty = (n: string) => spec.externalSystems.some((e) => norm(e.name) === norm(n));
      // Only our own synchronous requests repeat; a message from an outside party is an answer or a callback.
      // A write to a data store ("cancel ride", "update ride") is not a request with alternative answers.
      // A person doing something different ("reject ride" vs "accept ride") is always an alternative action, never an
      // answer, so this applies to our own parts' requests only (also keeps a second clean-up pass from undoing it).
      const person = (n: string) => spec.actors.some((x) => norm(x.name) === norm(n));
      if (opener2 && !alternativeRequest && !opener2.async && !outsideParty(opener2.from) && !person(opener2.from) && !storeNames.has(norm(opener2.to)) && !answers(a.steps, 0)) {
        const k = i.steps.findIndex(
          (x, n) => n >= a.afterStep && !x.async && !answers(i.steps, n) && norm(x.from) === norm(opener2.from) && norm(x.to) === norm(opener2.to),
        );
        if (k >= 0) {
          a.afterStep = k + 1;
          a.steps.shift();
          notes.add(`In "${i.name}", "${a.condition}" is now a different answer to "${i.steps[k].message}".`);
        }
      }
      // A branch can't fail a request that hasn't been made yet. When it opens with a message to the same party the
      // main path calls right after the split, and that message undoes something ("release reservation" before
      // "reserve room") or reports a failure ("no courier available" before "find courier"), the request comes
      // first: split after it and drop the misplaced opener, so the failure becomes that request's answer.
      {
        const op = a.steps[0];
        const next = i.steps[a.afterStep];
        const uiNames = (n: string) => spec.components.some((c) => c.kind === "ui" && norm(c.name) === norm(n));
        const undoes = /\b(release|cancel|refund|revert|roll ?back|undo|unassign|unreserve|void)\b/i;
        const fails = /\b(no|not|none|unavailable|fail(s|ed)?|reject(s|ed)?|declined?|denied|taken|timed out|timeout)\b/i;
        if (
          // (A person or their app choosing differently, "reject ride" vs "accept ride", is a real alternative.)
          op && next && !person(op.from) && !uiNames(op.from) &&
          !next.async && !answers(i.steps, a.afterStep) && !answers(a.steps, 0) &&
          norm(op.from) === norm(next.from) && norm(op.to) === norm(next.to) &&
          (undoes.test(op.message) || (!storeNames.has(norm(op.to)) && fails.test(op.message)))
        ) {
          a.afterStep += 1;
          a.steps.shift();
          notes.add(`In "${i.name}", the "${a.condition}" branch now starts after "${next.message}" (it can't fail before that request).`);
        }
      }
      // Steps every path shares come before the split: a request the main path sends right after the branch point,
      // to a party that answers later and that the branch never involves, moves before the branch, and so does an
      // answer from a party the branch never involves (the file arrives before extraction can fail).
      const inBranch = new Set(a.steps.flatMap((x) => [norm(x.from), norm(x.to)]));
      // The party still working on a call at the split decides between the paths ("assign driver" -> found one or
      // none): what it sends next to our own parts is the path it chose ("offer ride"), not a step both paths share.
      const open = i.steps.slice(0, a.afterStep).filter((c, n, arr) => !c.async && !arr.slice(n + 1).some((x) => norm(x.from) === norm(c.to) && norm(x.to) === norm(c.from)));
      const decider = open.length ? norm(open[open.length - 1].to) : "";
      while (a.afterStep < i.steps.length) {
        const s = i.steps[a.afterStep];
        const target = norm(s.to);
        // (A hand-off to an outside party is different: its answer is usually what the branch is about.)
        const toOutside = spec.externalSystems.some((e) => norm(e.name) === target);
        if (decider && norm(s.from) === decider && !toOutside && !answers(i.steps, a.afterStep)) break;
        if (answers(i.steps, a.afterStep)) {
          if (inBranch.has(norm(s.from))) break;
        } else {
          // Only messages sent without waiting (e.g. "send order to seller"): a call that waits for an answer may be
          // exactly what the branch is about.
          const answersLater = i.steps.slice(a.afterStep + 1).some((x) => norm(x.from) === target);
          if (!s.async || inBranch.has(target) || storeNames.has(target) || !answersLater) break;
        }
        a.afterStep += 1;
        notes.add(`In "${i.name}", "${s.message}" now happens before the "${a.condition}" branch (both paths need it).`);
      }
      // The answer that differs comes from the end of the call chain: when the part still working at the split
      // forwards the request (a gateway calling its outside party, a service calling another), the paths split after
      // that forward call, so the failure never appears before the request that causes it.
      for (;;) {
        const s = i.steps[a.afterStep];
        // The last request still waiting for its answer at the split (answers given as steps close their request).
        let lastCall: Step | undefined;
        for (let k = a.afterStep - 1; k >= 0 && !lastCall; k--) {
          const c = i.steps[k];
          if (c.async || norm(c.from) === norm(c.to) || answers(i.steps, k)) continue;
          const answered = i.steps.slice(k + 1, a.afterStep).some((x) => norm(x.from) === norm(c.to) && norm(x.to) === norm(c.from));
          if (answered) break;
          lastCall = c;
        }
        if (!s || !lastCall || s.async || norm(s.from) !== norm(lastCall.to) || norm(s.from) === norm(s.to)) break;
        if (storeNames.has(norm(s.to)) || inBranch.has(norm(s.to)) || answers(i.steps, a.afterStep)) break;
        a.afterStep += 1;
        notes.add(`In "${i.name}", the "${a.condition}" branch now starts after "${s.message}" reaches ${s.to}.`);
      }
      // A failure branch starts with the failure itself: if the last request before the split went to an outside
      // party that nobody waits on, and the branch doesn't open with that party's answer, add it.
      const last = i.steps[a.afterStep - 1];
      const outside = new Set(spec.externalSystems.map((e) => norm(e.name)));
      if (last && last.async && outside.has(norm(last.to)) && norm(a.steps[0]?.from ?? "") !== norm(last.to)) {
        a.steps.unshift({ from: last.to, to: last.from, message: a.condition, async: true, reply: "" });
      }
    }
  }
  // A reply on the main path is the success answer; the failure answer belongs to the branch. "reserved or already
  // taken" on the success path reads as a contradiction, so keep only the first answer.
  for (const i of spec.interactions) {
    if (!(i.alternatives ?? []).length) continue;
    for (const st of i.steps) if (st.reply && / or /i.test(st.reply)) st.reply = st.reply.split(/ or /i)[0].trim();
  }
  // A gateway is our adapter to an outside party; one that talks to none is an ordinary service (named as one), not a
  // design problem left open for the user to see.
  const externalNames = new Set(spec.externalSystems.map((e) => norm(e.name)));
  for (const c of spec.components.filter((x) => x.kind === "gateway")) {
    const talks = spec.interactions.flatMap(flowSteps).some((st) => (norm(st.from) === norm(c.name) && externalNames.has(norm(st.to))) || (norm(st.to) === norm(c.name) && externalNames.has(norm(st.from))));
    if (talks) continue;
    const old = c.name;
    const candidate = old.replace(/gateway$/i, "Service");
    const renamed = /gateway$/i.test(old) && !participantNames(spec).some((n) => norm(n) === norm(candidate)) ? candidate : old;
    c.kind = "service";
    if (renamed !== old) {
      c.name = renamed;
      const r = (n: string) => (norm(n) === norm(old) ? renamed : n);
      for (const i of spec.interactions) for (const st of flowSteps(i)) (st.from = r(st.from)), (st.to = r(st.to));
      for (const g of spec.goals) g.coveredBy = g.coveredBy.map(r);
      for (const d of spec.deployment) d.hosts = d.hosts.map(r);
      if (spec.requirements) spec.requirements.essentials = (spec.requirements.essentials ?? []).map(r);
    }
    notes.add(`${old} talks to no outside party, so it is a service${renamed !== old ? ` (now ${renamed})` : ""}, not a gateway.`);
  }
  // The outcome is reported by whoever has it: when a path ends with a part pushing the result to the user, but the
  // result arrived somewhere else after that part last took part ("mark delivered" in the delivery service, then
  // the order service shows "completed"), hand the result over first.
  const compNames = new Set(spec.components.map((c) => norm(c.name)));
  const userSide = (n: string) => spec.actors.some((x) => norm(x.name) === norm(n)) || spec.components.some((c) => c.kind === "ui" && norm(c.name) === norm(n));
  for (const i of spec.interactions) {
    const paths: [Step[], Step[]][] = [[i.steps, []], ...(i.alternatives ?? []).map((a) => [a.steps, i.steps.slice(0, a.afterStep)] as [Step[], Step[]])];
    for (const [own, prefix] of paths) {
      const all = [...prefix, ...own];
      const end = all[all.length - 1];
      if (!end || own.length === 0 || !end.async || !userSide(end.to) || !compNames.has(norm(end.from)) || userSide(end.from)) continue;
      const before = all.slice(0, -1);
      const lastSeen = before.map((x) => [x.from, x.to].map(norm).includes(norm(end.from))).lastIndexOf(true);
      if (lastSeen < 0) continue;
      // Who holds the latest result: the part that last wrote to a store, or the part that last received a message.
      const prev = before[before.length - 1];
      const holder = storeNames.has(norm(prev.to)) ? prev.from : prev.to;
      if (!compNames.has(norm(holder)) || norm(holder) === norm(end.from)) continue;
      // Only when the result reached the holder later on its own (a callback), not as part of a call still open.
      const later = before.slice(lastSeen + 1);
      if (!later.some((x) => x.async && norm(x.to) === norm(holder))) continue;
      const result = meaningfulReply(prev.reply) || prev.message;
      own.splice(own.length - 1, 0, { from: holder, to: end.from, message: result, async: true, reply: "" });
      notes.add(`In "${i.name}", ${holder} now hands "${result}" to ${end.from} before it tells the user.`);
    }
  }
  // Essentials are element names; a description that matches no declared element ("Availability and booking
  // service") is dropped instead of being reported as a missing element.
  if (spec.requirements?.essentials?.length) {
    const known = new Set(participantNames(spec).map(loose));
    const kept = spec.requirements.essentials.filter((e) => known.has(loose(e)));
    if (kept.length < spec.requirements.essentials.length) {
      notes.add(`Essentials that name no element were dropped: ${spec.requirements.essentials.filter((e) => !known.has(loose(e))).join(", ")}.`);
      spec.requirements.essentials = kept;
    }
  }
  // requires = what each component really sends messages to (an interface when the target offers one).
  const comps = new Map(spec.components.map((c) => [norm(c.name), c]));
  const names = new Map([...spec.dataStores, ...spec.externalSystems].map((x) => [norm(x.name), x.name]));
  const needs = new Map<string, string[]>();
  for (const i of spec.interactions) {
    for (const s of flowSteps(i)) {
      const from = comps.get(norm(s.from));
      if (!from || norm(s.from) === norm(s.to)) continue;
      const target = comps.get(norm(s.to));
      const dep = target ? (target.provides.find((p) => p.trim()) ?? target.name) : names.get(norm(s.to));
      if (!dep) continue;
      const list = needs.get(from.name) ?? [];
      if (!list.some((d) => norm(d) === norm(dep))) list.push(dep);
      needs.set(from.name, list);
    }
  }
  for (const c of spec.components) c.requires = needs.get(c.name) ?? [];
  return { spec, notes: [...notes] };
}

// ---- One main database instead of one per pipeline step ----

/**
 * Merges the system's own databases into one, renaming it everywhere. A database that flows only ever read (never
 * write) holds data the system doesn't own (the user's existing records, a legacy system), so it stays separate.
 * Object stores, queues, caches and search indexes stay separate because they hold a different kind of data.
 */
export function consolidateDatabases(input: DesignSpec): { spec: DesignSpec; notes: string[] } {
  const steps = input.interactions.flatMap(flowSteps);
  const touches = (n: string) => steps.filter((s) => norm(s.to) === norm(n)).length;
  const written = (n: string) => steps.some((s) => norm(s.to) === norm(n) && /writ|sav|stor|insert|updat|creat|record|persist|upsert|delet|put|add|set|mark|append|log/i.test(s.message));
  const dbs = input.dataStores.filter((d) => d.kind === "database" && (written(d.name) || touches(d.name) === 0));
  if (dbs.length <= 1) return { spec: input, notes: [] };

  const spec = structuredClone(input);
  const keep = [...dbs].sort((a, b) => touches(b.name) - touches(a.name))[0].name;
  const merged = new Set(dbs.map((d) => norm(d.name)));
  const rename = (n: string) => (merged.has(norm(n)) ? keep : n);
  const uniq = (xs: string[]) => [...new Map(xs.map((x) => [norm(x), x])).values()];

  spec.dataStores = [
    ...spec.dataStores.filter((d) => !merged.has(norm(d.name))),
    { name: keep, kind: "database", holds: uniq(dbs.flatMap((d) => d.holds)) },
  ];
  for (const g of spec.goals) g.coveredBy = uniq(g.coveredBy.map(rename));
  for (const c of spec.components) c.requires = uniq(c.requires.map(rename));
  for (const d of spec.deployment) d.hosts = uniq(d.hosts.map(rename));
  for (const i of spec.interactions) {
    const seen = new Set<string>();
    i.steps = i.steps
      .map((s) => ({ ...s, from: rename(s.from), to: rename(s.to) }))
      .filter((s) => {
        const key = `${norm(s.from)}>${norm(s.to)}>${s.message}`;
        return seen.has(key) ? false : (seen.add(key), true);
      });
    for (const a of i.alternatives ?? []) a.steps = a.steps.map((s) => ({ ...s, from: rename(s.from), to: rename(s.to) }));
  }
  return { spec, notes: [`Merged ${dbs.length} databases (${dbs.map((d) => d.name).join(", ")}) into ${keep}; each pipeline step is a table, not a separate database.`] };
}
