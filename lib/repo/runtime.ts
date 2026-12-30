import { arrowSentence } from "./display";
import type { RepoEdge, RepoGraph, RepoPart } from "./graph";
import { prefixAssigner } from "./imports";
import type { FinalFlow } from "./map";
import { RULES, capArrows, protectHandoffs } from "./rules";
import type { Signal } from "./signals";
import type { RepoSource } from "./source";
import type { Understanding } from "./understand";

/** Static evidence can identify a protocol or a delegated operation, never a deployment or vendor. */
export function runtimeGraph(input: RepoGraph, u: Understanding, signals: Signal[], src: Pick<RepoSource, "files">) {
  const owner = prefixAssigner(u.modules);
  const groups = [...input.groups];
  const parts = input.parts.map((p) => ({ ...p }));
  let edges: RepoEdge[] = input.edges.map((e) => ({ ...e }));
  const ids = new Set([...parts, ...groups].map((x) => x.id));
  function fresh(id: string) {
    while (ids.has(id)) id += "-x";
    ids.add(id);
    return id;
  }
  function add(label: string, description: string, boundary: RepoPart["boundary"], actor = false) {
    const layer = actor ? "actor" : boundary === "environment" ? "entry" : boundary === "dependency" ? "engine" : "external";
    const compatible = (name: string) => {
      if (actor) return true;
      if (boundary === "environment") return /\b(http|web|wsgi|asgi|request dispatch|runtime entry|servers?)\b/i.test(name);
      if (boundary === "dependency") return /\bruntime dependencies\b/i.test(name) ||
        (/router/i.test(label) ? /\b(?:router|routing)\b/i : /\bmiddleware\b/i).test(name);
      return /\b(?:external|outside|remote|network)\b/i.test(name);
    };
    let group = groups.find((g) => g.layer === layer && compatible(g.label))?.id;
    if (!group) {
      group = fresh("runtime-" + layer);
      groups.push({ id: group, label: actor ? "Callers" : layer === "entry" ? "Runtime entry" : layer === "engine" ? "Runtime dependencies" : "Outside services", layer, kind: layer === "engine" ? "library" : layer === "entry" ? "api" : "external" });
    }
    // A model may already have named the host as an actor. Keep its id for flow references,
    // but move it into the entry group so the incoming request never targets an actor.
    const host = boundary === "environment" ? parts.find((p) => p.kind === "actor" && p.label.toLowerCase().endsWith(label.toLowerCase())) : undefined;
    const id = host?.id ?? fresh("runtime-" + layer);
    const part: RepoPart = { id, group, label, description, kind: actor ? "actor" : "external", boundary, main: null, paths: [], fileCount: 0, actorKind: actor ? "service" : undefined };
    if (host) Object.assign(host, part);
    else parts.push(part);
    return id;
  }
  const connect = (from: string, to: string, label: string, source: "code" | "inferred") => {
    if (from === to) return;
    const existing = edges.find((e) => e.from === from && e.to === to);
    if (existing) Object.assign(existing, { primary: true, label, source });
    else edges.push({ from, to, label, primary: true, source });
  };
  const primary = u.flows[0]?.steps ?? [];
  const wrapper = (id: string) => {
    const p = parts.find((p) => p.id === id);
    return /\b(?:guard|middleware|interceptor|filter|wrapper)\b/i.test((p?.label + " " + (p?.main ?? "")).replace(/[_/.-]/g, " "));
  };
  const hostScore = (id: string) =>
    (wrapper(id) ? -30 : 0) + (primary.some((p) => p.part === id) ? 3 : 0) +
    (edges.some((e) => e.from === id && /\b(?:dispatches|routes|handles)\b/i.test(e.label)) ? 6 : 0) +
    (signals.some((s) => owner(s.file) === id && ["HTTP API", "Request dispatch"].includes(s.role)) ? 5 : 0);
  const hosts = signals.filter((s) => (["ASGI","WSGI"].includes(s.role) || (s.role === "HTTP server" && /create(?:Secure)?Server|ListenAndServe/.test(s.call))))
    .map((s) => ({ s, id: owner(s.file) }))
    .filter(({ id }) => parts.some((p) => p.id === id))
    .sort((a,b) => hostScore(b.id!) - hostScore(a.id!));
  const host = hosts[0];
  if (host?.id && ["framework","service","web-app","library"].includes(u.profile?.kind ?? "")) {
    const { s } = host;
    let id = host.id;
    // A protocol signature on a guard is not proof that it owns the listener.
    // Prefer the application registering that wrapper, or the serving module
    // already targeted by the caller. Never infer guard -> app from an import.
    if (wrapper(id)) {
      const applications = parts.filter((m) =>
        m.kind === "code" && !wrapper(m.id) &&
        !/\bcli\b/i.test(m.label) &&
        (signals.some((sig) => owner(sig.file) === m.id && ["HTTP API", "HTTP server", "Request dispatch"].includes(sig.role)) ||
          /\b(?:application|http api|web server|request handler)\b/i.test(m.label)) &&
        (edges.some((e) => e.from === m.id && e.to === id && e.source === "code") ||
          signals.some((sig) => sig.role === "HTTP API" && owner(sig.file) === m.id &&
            sig.file.split("/").slice(0,-1).join("/") === s.file.split("/").slice(0,-1).join("/")) ||
          edges.some((e) => e.to === m.id && parts.some((p) => p.id === e.from && p.kind === "actor" && /browser|http|api client/i.test(p.label)))));
      const app = applications.sort((a,b) => hostScore(b.id) - hostScore(a.id))[0];
      if (app) id = app.id;
    }
    const protocol = s.role === "HTTP server" ? "HTTP" : s.role;
    const label = protocol + " server";
    const caller = parts.find((p) => p.kind === "actor" && /^(?:http|api|web|rest) client$|^browser( user)?$/i.test(p.label));
    const client = caller?.id ?? add("HTTP client", "Sends an incoming request.", undefined, true);
    const server = add(label, "Runtime interface found in " + s.file + ":" + s.line, "environment");
    edges = edges.filter((e) => (e.from !== client || e.to === server) && (e.from !== server || e.to === id));
    connect(client, server, "sends request", "inferred");
    connect(server, id, "dispatches request", "inferred");
    if (id === host.id) edges.find((e) => e.from === server && e.to === id)!.evidence =
      { kind: "interface", file: s.file, line: s.line };
  }

  // A low-level outbound transport establishes a destination even when its hostname is supplied by the caller.
  for (const s of signals.filter((s) => s.role === "HTTP transport")) {
    const id = owner(s.file);
    if (!id || !parts.some((p) => p.id === id) || !/http|request|transport/i.test(u.profile?.operation ?? "")) continue;
    if (edges.some((e) => e.from === id && parts.some((p) => p.id === e.to && p.kind === "external"))) continue;
    const remote = parts.find((p) => p.boundary === "remote")?.id ?? add("Remote HTTP server", "Destination supplied at runtime.", "remote");
    connect(id, remote, "sends request", "code");
    edges.find((e) => e.from === id && e.to === remote)!.evidence = { kind: "call", file: s.file, line: s.line };
    break;
  }

  // Only show a delegated runtime package with both an import binding and a matching use.
  const dependencies = new Map<string,string>();
  for (const s of signals.filter((s) => /^(Routing|Middleware|Request dispatch|HTTP server)$/.test(s.role))) {
    const id = owner(s.file);
    if (!id || !parts.some((p) => p.id === id) || dependencies.size >= 3) continue;
    const text = src.files.get(s.file)?.text?.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "") ?? "";
    for (const m of text.matchAll(/^\s*(?:(?:const|var|let)\s+(\w+)\s*=\s*require\(\s*|import\s+(\w+)\s+from\s+)['"]([@\w/-]+)['"]/gm)) {
      const name = m[1] ?? m[2], pkg = m[3];
      if (!/router|middleware|compose/i.test(pkg) || !new RegExp("\\b" + name + "\\s*\\(").test(text.slice(m.index! + m[0].length))) continue;
      const routing = /router/i.test(pkg);
      if (parts.some((p) => p.kind === "code" && /router|routing/i.test(p.label)) && routing) continue;
      const dep = dependencies.get(pkg) ?? add(routing ? "Router" : "Middleware composition", "Delegated to " + pkg + " in " + s.file, "dependency");
      dependencies.set(pkg, dep);
      const dispatch = /\b(?:this|self|app)\.router\.handle\s*\(/.test(text);
      connect(id, dep, routing ? (dispatch ? "dispatches requests" : "creates router") : "composes middleware", "code");
      edges.find((e) => e.from === id && e.to === dep)!.evidence = { kind: "call", file: s.file };
    }
  }
  protectHandoffs(edges, parts);
  const actors = new Set(parts.filter((p) => p.kind === "actor").map((p) => p.id));
  return { ...input, groups, parts, edges: capArrows(edges, actors).edges };
}

/** Expand only an actual two-edge host handoff. Do not invent links across gaps. */
export function hostedFlows(graph: RepoGraph, flows: FinalFlow[]): FinalFlow[] {
  return flows.map((flow) => {
    const [a, b] = flow.steps;
    const via = graph.parts.find((p) => p.boundary === "environment" &&
      graph.edges.some((e) => e.from === a?.part && e.to === p.id) &&
      graph.edges.some((e) => e.from === p.id && e.to === b?.part));
    if (!via) {
      const host = graph.parts.find((p) => p.id === a?.part && p.boundary === "environment");
      const client = host && graph.edges.find((e) => e.to === host.id)?.from;
      return client ? { ...flow, steps: [{part: client, file: null, action: "Sends a request."}, ...flow.steps] } : flow;
    }
    return { ...flow, steps: [a, { part: via.id, file: null, action: "Dispatches the incoming request." }, ...flow.steps.slice(1)] };
  });
}

/** Measure directed reachability without inventing links. */
export function auditRuntime(graph: RepoGraph, flows: FinalFlow[]) {
  const reached = new Set(graph.parts.filter((p) => p.kind === "actor").map((p) => p.id));
  const queue = [...reached];
  for (const id of queue) {
    for (const e of graph.edges) if (!e.secondary && e.from === id && !reached.has(e.to)) {
      reached.add(e.to);
      queue.push(e.to);
    }
  }
  const unreachable = graph.parts.filter((p) => p.kind === "code" && !reached.has(p.id)).map((p) => p.id);
  return { unreachable, unreachableParts: unreachable.length, primarySteps: flows[0]?.steps.length ?? 0 };
}

const ENTRY_FILE = /(^|\/)(index|__init__|main|mod|lib)\.[a-z]+$/i;

/**
 * Connect boxes nothing reaches, without inventing calls (applied before connectRuntime):
 * 1. A package entry the actor skips (a facade or factory with arrows into the module the actor points at) is put
 *    back on the path: actor → entry → module. The actor's direct arrow stays, shown on hover.
 * 2. An adapter that only calls outside services and that no import reaches (loaded dynamically, by name) is used by
 *    its nearest reachable sibling: same group first, then the longest shared folder. The arrow is "inferred"
 *    (dashed), never "code". Imports win: a box any reachable module imports is left to connectRuntime.
 */
export function reachEntries(graph: RepoGraph, imports: Map<string, Map<string, number>> = new Map()): RepoGraph {
  const edges = graph.edges.map((e) => ({ ...e }));
  const parts = new Map(graph.parts.map((p) => [p.id, p]));
  const groups = new Map(graph.groups.map((g) => [g.id, g]));
  const reach = () => {
    const seen = new Set(graph.parts.filter((p) => p.kind === "actor").map((p) => p.id));
    for (const id of seen) for (const e of edges) if (!e.secondary && e.from === id) seen.add(e.to);
    return seen;
  };
  const out = (id: string) => edges.filter((e) => e.from === id && !e.secondary).length;
  let reached = reach();
  const stranded = () => graph.parts.filter((p) => p.kind === "code" && !reached.has(p.id) && !edges.some((e) => e.to === p.id && !e.secondary));

  for (const u of stranded()) {
    const entry = groups.get(u.group)?.layer === "entry" || ENTRY_FILE.test(u.main ?? "") || /\b(facade|factory|entry|public api)\b/i.test(u.label);
    if (!entry) continue;
    const targets = new Set(edges.filter((e) => e.from === u.id && !e.secondary).map((e) => e.to));
    const skip = edges.find((e) => !e.secondary && parts.get(e.from)?.kind === "actor" && targets.has(e.to));
    if (!skip) continue;
    edges.push({ from: skip.from, to: u.id, label: skip.label || "uses", source: skip.source ?? "inferred" });
    skip.secondary = true;
    reached = reach();
  }

  const dirs = (p: { main?: string | null }) => (p.main ?? "").split("/").slice(0, -1);
  const shared = (a: string[], b: string[]) => {
    let n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n++;
    return n;
  };
  const imported = (id: string) => [...imports].some(([from, row]) => reached.has(from) && (row.get(id) ?? 0) > 0);
  for (const u of stranded()) {
    const calls = edges.filter((e) => e.from === u.id && !e.secondary);
    if (!calls.length || !calls.every((e) => parts.get(e.to)?.kind === "external") || imported(u.id)) continue;
    const near = graph.parts
      .filter((p) => p.kind === "code" && p.id !== u.id && reached.has(p.id) && out(p.id) < RULES.maxOut)
      .map((p) => ({ p, group: p.group === u.group ? 1 : 0, depth: shared(dirs(p), dirs(u)) }))
      .filter((x) => x.group || x.depth >= 2)
      .sort((a, b) => b.group - a.group || b.depth - a.depth || out(a.p.id) - out(b.p.id) || a.p.id.localeCompare(b.p.id))[0];
    if (!near) continue;
    edges.push({ from: near.p.id, to: u.id, label: "uses", source: "inferred" });
    reached = reach();
  }
  return { ...graph, edges };
}

/** Recover reachable paths from actual module imports only. An import is a dependency, not a call. */
export function connectRuntime(
  graph: RepoGraph,
  imports: Map<string, Map<string, number>>,
  files: [string,string][] = [],
): RepoGraph {
  const edges = graph.edges.map((e) => ({ ...e }));
  const parts = new Set(graph.parts.map((p) => p.id));
  const reached = new Set(graph.parts.filter((p) => p.kind === "actor").map((p) => p.id));
  const visit = () => {
    const queue = [...reached];
    for (const id of queue) for (const e of edges) {
      if (e.from !== id || e.secondary || reached.has(e.to)) continue;
      reached.add(e.to);
      queue.push(e.to);
    }
  };
  visit();
  const links = [...imports].flatMap(([from, row]) => [...row].map(([to, n]) => ({ from, to, n })))
    .filter(({from,to}) => parts.has(from) && parts.has(to));
  for (const e of edges) if (e.secondary && e.source === "code")
    links.push({from:e.from, to:e.to, n:e.weight ?? 1});
  links.sort((a,b) => b.n - a.n);
  function direct() {
    for (;;) {
      const link = links.find(({from,to}) => reached.has(from) && !reached.has(to));
      if (!link) return;
      const existing = edges.find(e => e.from === link.from && e.to === link.to);
      const edge: RepoEdge = {from:link.from,to:link.to,weight:link.n,label:"imports",source:"code"};
      if (!existing) edges.push(edge);
      else {
        if (existing.source !== "code") Object.assign(existing,edge);
        existing.secondary = false;
      }
      visit();
    }
  }
  direct();
  // A small intermediary file may be absent from the overview. Preserve a two-hop
  // import chain as indirect evidence, without claiming a direct runtime call.
  const owner = prefixAssigner(graph.parts);
  const incoming = new Map<string, {from:string; file:string}>();
  if (files.length && graph.parts.some((p) => p.kind === "code" && !reached.has(p.id))) {
    for (const [file,via] of files) {
      const from = owner(file);
      if (from && reached.has(from) && !owner(via) && !incoming.has(via)) incoming.set(via,{from,file});
    }
    for (const [via,target] of files) {
      const first = incoming.get(via);
      if (!first) continue;
      const to = owner(target);
      if (!to || reached.has(to)) continue;
      edges.push({from:first.from,to,label:"indirect import",source:"code",
        evidence:{kind:"import",file:first.file,via,target}});
      visit();
      direct();
    }
  }
  const kept = graph.parts.filter((p) => p.kind === "code" || edges.some((e) => e.from === p.id || e.to === p.id));
  let group = "supporting";
  while (graph.groups.some(g => g.id === group) || parts.has(group)) group += "-x";
  const result = kept.map(p => p.kind === "code" && !reached.has(p.id) ? {...p, secondary:true, group} : p);
  const groups = graph.groups.filter(g => result.some(p => p.group === g.id));
  if (result.some(p => p.group === group)) groups.push({id:group,label:"Supporting",layer:"data",kind:"other"});
  return {...graph, parts:result, groups, edges};
}

/** Prefer dispatch over incidental dependencies. Walk simple paths only, bounded by the flow schema. */
export function runtimeFlows(graph: RepoGraph, checked: FinalFlow[]): FinalFlow[] {
  const long = checked.find(f => new Set(f.steps.map(s=>s.part)).size >= 3);
  if (long) return [long,...checked.filter(f=>f!==long)];
  const parts = new Map(graph.parts.map(p=>[p.id,p]));
  const rank = (e:RepoEdge) => (e.primary ? 12 : 0) + (e.source==="code"?2:0)
    + (/dispatch|rout|handle|respond|middleware|invoke|execute|send/i.test(e.label)?7:0)
    + (parts.get(e.to)?.boundary==="environment"?10:0)
    - (/import|config|log|util/i.test(e.label)?8:0);
  let best:RepoEdge[] = [], score = -Infinity;
  for(const actor of graph.parts.filter(p=>p.kind==="actor")){
    let paths: RepoEdge[][] = [[]];
    for(let depth=1;depth<8 && paths.length;depth++){
      paths = paths.flatMap(path=>graph.edges.filter(e=>!e.secondary &&
        e.from===(path.at(-1)?.to ?? actor.id) && e.to!==actor.id && parts.has(e.to) &&
        !path.some(x=>x.to===e.to)).map(e=>[...path,e]));
      const value=(path:RepoEdge[])=>path.reduce((n,e)=>n+rank(e)+3,0);
      paths.sort((a,b)=>value(b)-value(a));
      paths=paths.slice(0,32);
      for(const path of paths) if(depth>=2 && path.some(e=>parts.get(e.to)?.kind==="code") && value(path)>score){
        best=path;
        score=value(path);
      }
    }
  }
  if(!best.length) return checked;
  const start=parts.get(best[0].from)!;
  const steps=[{part:start.id,file:null,action:start.description || start.label},
    ...best.map(e=>{
      const p=parts.get(e.to)!;
      return {part:p.id,file:p.main ?? null,action:arrowSentence(parts.get(e.from)!.label,e.label,p.label)};
    })];
  return [{title:start.label+" to "+parts.get(best.at(-1)!.to)!.label,steps},...checked].slice(0,4);
}
