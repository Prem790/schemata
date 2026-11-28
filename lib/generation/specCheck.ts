import type { DesignSpec } from "@/lib/schemas";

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
    for (const s of i.steps) {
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
    for (const s of i.steps) {
      if (uis.has(norm(s.from)) && backends.has(norm(s.to))) {
        issues.push(`UI "${s.from}" talks to "${s.to}" directly ("${s.message}"). Route it through a service the UI calls.`);
      }
    }
  }

  issues.push(...existingSetupIssues(spec, prompt));
  issues.push(...pipelineIssues(spec));

  // Schedulers only trigger work; they must not talk to external systems or data stores directly.
  const schedulers = new Set(spec.components.filter((c) => c.kind === "scheduler").map((c) => norm(c.name)));
  const outside = new Set([...spec.externalSystems, ...spec.dataStores.filter((d) => d.kind !== "queue")].map((x) => norm(x.name)));
  for (const i of spec.interactions) {
    for (const s of i.steps) {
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

  // State machine transitions must use declared states.
  for (const m of spec.stateMachines) {
    const states = new Set(m.states.map(norm));
    for (const t of m.transitions) {
      for (const s of [t.from, t.to]) {
        if (!states.has(norm(s)) && s !== "[*]") issues.push(`State machine "${m.entity}" uses undeclared state "${s}".`);
      }
    }
  }

  return [...new Set(issues)].slice(0, 25);
}

// ---- The user's existing setup (current controls, policies, legacy data) ----

const EXISTING_PROMPT =
  /\b(existing|current|our|in-house|internal|legacy|present)\s+(compliance\s+|internal\s+)?(setup|set-up|set up|controls?|polic(?:y|ies)|process(?:es)?|framework|procedures?|systems?|rules?|obligations?|registers?|baseline|practices?)\b/i;
const SOURCE_NAME = /existing|current|control|polic|register|baseline|framework|inventory|legacy|internal|procedure|setup|obligation/;
const GAP_GOAL = /gap|compar|against|existing|current|baseline|deviation|mismatch/i;

export function mentionsExistingSetup(prompt: string): boolean {
  return EXISTING_PROMPT.test(prompt);
}

/** Data stores or external systems that look like they hold the user's existing setup. */
export function existingSources(spec: DesignSpec): string[] {
  const stores = spec.dataStores.filter((d) => SOURCE_NAME.test(norm(d.name)) || d.holds.some((h) => SOURCE_NAME.test(norm(h))));
  const exts = spec.externalSystems.filter((e) => SOURCE_NAME.test(norm(e.name)) || SOURCE_NAME.test(norm(e.description)));
  return [...stores, ...exts].map((x) => x.name);
}

const gapGoals = (spec: DesignSpec) => spec.goals.filter((g) => GAP_GOAL.test(g.description));

function existingSetupIssues(spec: DesignSpec, prompt: string): string[] {
  if (!mentionsExistingSetup(prompt)) return [];
  const sources = existingSources(spec);
  if (sources.length === 0) {
    return [
      'The request compares against the user\'s existing setup, but no data store or external system holds it. Add one (e.g. "ExistingControlsStore" holding the current controls and policies), read it in the gap-analysis interaction, and list it in that goal\'s coveredBy.',
    ];
  }
  const src = new Set(sources.map(norm));
  return gapGoals(spec)
    .filter((g) => !g.coveredBy.some((n) => src.has(norm(n))))
    .map((g) => `Goal ${g.id} ("${g.description}") compares against the existing setup but does not list its source (${sources.join(" or ")}) in coveredBy.`);
}

/**
 * Deterministic safety net, applied after the LLM fix attempt: if the request is about an existing setup and the
 * spec still has nowhere that setup lives, add the store and wire it into the gap analysis.
 * Returns the (possibly) patched spec and a note per change.
 */
export function ensureExistingSetup(input: DesignSpec, prompt: string): { spec: DesignSpec; notes: string[] } {
  if (!mentionsExistingSetup(prompt)) return { spec: input, notes: [] };
  const spec = structuredClone(input);
  const notes: string[] = [];
  const goals = gapGoals(spec);
  const componentNames = new Map(spec.components.map((c) => [norm(c.name), c.name]));

  let sources = existingSources(spec);
  if (sources.length === 0) {
    const name = "ExistingControlsStore";
    const holds = spec.dataEntities.filter((e) => /control|polic|obligation|procedure/i.test(e.name)).map((e) => e.name);
    spec.dataStores.push({ name, kind: "database", holds });
    sources = [name];
    notes.push(`Added ${name} for the existing compliance setup the request compares against.`);
  }
  const source = sources[0];

  // The component that does the comparison: from the gap goal, else by name, else the first service.
  const analyzer =
    goals.flatMap((g) => g.coveredBy).map((n) => componentNames.get(norm(n))).find(Boolean) ??
    spec.components.find((c) => /gap|compar|analy|assess|match/i.test(c.name))?.name ??
    spec.components.find((c) => c.kind === "service")?.name;

  for (const g of goals) {
    if (!g.coveredBy.some((n) => norm(n) === norm(source))) g.coveredBy.push(source);
  }

  const inFlow = spec.interactions.some((i) => i.steps.some((s) => norm(s.from) === norm(source) || norm(s.to) === norm(source)));
  if (!inFlow && analyzer && spec.interactions.length > 0) {
    const main = [...spec.interactions].sort((a, b) => b.steps.length - a.steps.length)[0];
    const at = main.steps.findIndex((s) => norm(s.to) === norm(analyzer));
    main.steps.splice(at >= 0 ? at + 1 : main.steps.length, 0, {
      from: analyzer,
      to: source,
      message: "read existing controls and policies",
      async: false,
    });
    const comp = spec.components.find((c) => c.name === analyzer);
    if (comp && !comp.requires.some((r) => norm(r) === norm(source))) comp.requires.push(source);
    notes.push(`${analyzer} now reads ${source} during gap analysis.`);
  }

  const isStore = spec.dataStores.some((d) => norm(d.name) === norm(source));
  if (isStore && spec.deployment.length && !spec.deployment.some((d) => d.hosts.some((h) => norm(h) === norm(source)))) {
    const storeNames = new Set(spec.dataStores.map((d) => norm(d.name)));
    const node = spec.deployment.find((d) => d.hosts.some((h) => storeNames.has(norm(h)))) ?? spec.deployment[0];
    node.hosts.push(source);
  }
  return { spec, notes };
}

// ---- Automated pipeline: scheduled work must run end to end without the UI ----

const PROCESSING = /pars|extract|analy|gap|impact|assess|classif|process|enrich|match|score/i;

/** Components the scheduler's work reaches by following calls (not through the UI, actors or plain data stores). */
export function reachableFromScheduler(spec: DesignSpec): Set<string> {
  const ui = new Set(spec.components.filter((c) => c.kind === "ui").map((c) => norm(c.name)));
  const callers = new Set([
    ...spec.components.filter((c) => c.kind !== "ui").map((c) => norm(c.name)),
    ...spec.dataStores.filter((d) => d.kind === "queue").map((d) => norm(d.name)),
  ]);
  const edges = new Map<string, Set<string>>();
  for (const i of spec.interactions) {
    for (const s of i.steps) {
      const [a, b] = [norm(s.from), norm(s.to)];
      if (!callers.has(a) || ui.has(b)) continue;
      if (!edges.has(a)) edges.set(a, new Set());
      edges.get(a)!.add(b);
    }
  }
  const start = spec.components.filter((c) => c.kind === "scheduler").map((c) => norm(c.name));
  const seen = new Set(start);
  const todo = [...start];
  while (todo.length) for (const n of edges.get(todo.pop()!) ?? []) if (!seen.has(n)) (seen.add(n), todo.push(n));
  return seen;
}

function pipelineIssues(spec: DesignSpec): string[] {
  if (!spec.components.some((c) => c.kind === "scheduler")) return [];
  const reached = reachableFromScheduler(spec);
  const stranded = spec.components.filter((c) => c.kind !== "ui" && PROCESSING.test(c.name) && !reached.has(norm(c.name)));
  if (stranded.length === 0) return [];
  return [
    `Scheduled processing stops early: ${stranded.map((c) => c.name).join(", ")} ${stranded.length > 1 ? "are" : "is"} never triggered by the scheduler's flow, so a user would have to start ${stranded.length > 1 ? "them" : "it"} from the UI. Make the worker trigger them (directly, through a queue, or through one orchestrating service) so the whole pipeline runs automatically. The UI only reads results.`,
  ];
}

// ---- One main database instead of one per pipeline step ----

/**
 * Merges every "database" store except the user's existing-setup source into one, renaming it everywhere.
 * Object stores, queues, caches and search indexes stay separate because they hold a different kind of data.
 */
export function consolidateDatabases(input: DesignSpec): { spec: DesignSpec; notes: string[] } {
  const existing = new Set(existingSources(input).map(norm));
  const dbs = input.dataStores.filter((d) => d.kind === "database" && !existing.has(norm(d.name)));
  if (dbs.length <= 1) return { spec: input, notes: [] };

  const spec = structuredClone(input);
  const keep =
    dbs.find((d) => /main|app|core|platform|^[a-z]+db$/i.test(d.name) && !PROCESSING.test(d.name))?.name ??
    `${(spec.title.match(/[A-Za-z]+/)?.[0] ?? "Main").replace(/^./, (c) => c.toUpperCase())}Database`;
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
  }
  return { spec, notes: [`Merged ${dbs.length} databases (${dbs.map((d) => d.name).join(", ")}) into ${keep}; each pipeline step is a table, not a separate database.`] };
}
