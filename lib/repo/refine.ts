import type { Profile } from "./candidates";
import type { RepoGraph } from "./graph";
import { type ImportGraph, prefixAssigner } from "./imports";
import { type Channel, RULES, isUtilityModule } from "./rules";
import { type Signal, anchors, isDocumentationSource } from "./signals";
import type { Understanding } from "./understand";

/**
 * Engine v5 rules that use the code signals, applied around the two model passes:
 * - a file holding a real capability is a module's main file, or gets its own module (within the budget);
 * - an outside service is backed by its call site when the model points at one (that arrow is drawn from the code);
 * - a box nothing points at gets an arrow from the main file that imports it directly;
 * - for libraries, documentation examples, test helpers, maintenance tools and generic helpers leave the overview.
 */

export type Proof = { id: string; file: string; excerpt: string };
export type ExternalEvidence = { id: string; from: string; signal: Signal };

/**
 * Makes the files with real capabilities visible. If a module already reads it first, it moves to the entry layer when
 * it's a server. If it sits in a module whose main file is only a re-export (index, __init__) or a utility, it becomes
 * that module's main file. If no module owns it and there is room, it gets its own module, named after its roles.
 */
export function refineModules(u: Understanding, signals: Signal[], limit: number, preserve = false): { modules: Understanding["modules"]; added: string[] } {
  const modules = u.modules.map((m) => ({ ...m, paths: [...m.paths] }));
  const added: string[] = [];
  const taken = new Set([...modules, ...u.actors, ...u.externals].map((p) => p.id));
  const files = new Map(anchors(signals));
  if (preserve) for (const signal of signals) {
    if (!files.has(signal.file) && !isDocumentationSource(signal.file)) files.set(signal.file, [signal.role]);
  }
  const protectedFiles = new Set(signals.map((s) => s.file));
  for (const [file, roles] of files) {
    const entry = roles.some((r) => r === "Protocol server" || r === "HTTP API" || r === "HTTP server" || r === "Command line");
    const mine = modules.find((m) => m.main === file);
    if (mine) {
      if (entry) mine.layer = "entry";
      continue;
    }
    const ownerId = prefixAssigner(modules)(file);
    const owner = modules.find((m) => m.id === ownerId);
    if (preserve && isUtilityModule([file])) continue;
    // Keep a signal-bearing main intact. An exact claim wins over directory ownership in assignModules.
    const replaceable = owner?.main && !protectedFiles.has(owner.main) &&
      (isUtilityModule([owner.main]) || /^(?:index|__init__|mod)\./.test(owner.main.split("/").pop()!));
    if (owner && (!preserve || !owner.main || replaceable)) {
      const mainName = owner.main?.split("/").pop() ?? "";
      if (!owner.main || isUtilityModule([owner.main]) || /^(?:index|__init__|mod)\./.test(mainName)) owner.main = file;
      continue;
    }
    if (isUtilityModule([file])) continue;
    // Several files with the same roles in one folder (hono's six routers) are one module, not six boxes.
    const label = roles.slice(0, 2).join(" & ");
    const folder = file.slice(0, file.lastIndexOf("/", file.lastIndexOf("/") - 1) + 1);
    const sibling = modules.find((m) => m.id.startsWith("role-") && m.label === label && m.paths.every((p) => p.startsWith(folder)));
    if (sibling) {
      sibling.paths.push(file);
      sibling.fileCount = sibling.paths.length;
      continue;
    }
    if (modules.length >= limit) continue;
    let id = `role-${modules.length + 1}`;
    while (taken.has(id)) id += "-x";
    taken.add(id);
    const first = signals.find((s) => s.file === file && (preserve || !s.remote))!;
    modules.push({ id, label, layer: entry ? "entry" : "core", main: file, paths: [file], fileCount: 1, description: `${label}: found at ${first.call} in ${file}.` });
    added.push(label);
  }
  return { modules, added };
}

const ROLE_CHANNEL: Record<string, Channel> = { "HTTP server": "http", "HTTP API": "http", "Protocol server": "mcp", "Command line": "cli" };

/** The channels each module provably serves: the roles found in its files (a server in it, a CLI parser...). */
export function provenChannels(modules: Understanding["modules"], signals: Signal[]): Map<string, Set<Channel>> {
  const owner = prefixAssigner(modules);
  const out = new Map<string, Set<Channel>>();
  for (const s of signals) {
    const ch = ROLE_CHANNEL[s.role];
    const id = ch && owner(s.file);
    if (!ch || !id) continue;
    out.set(id, new Set([...(out.get(id) ?? []), ch]));
  }
  return out;
}

/**
 * Outside services the model backed with a call site: the file must hold a remote-call signal whose text matches the
 * model's excerpt, and a module must own that file. Each call site backs one service. The production analysis keeps only proven services.
 */
export function externalEvidence(u: Understanding, signals: Signal[], proof: Proof[]): ExternalEvidence[] {
  const owner = prefixAssigner(u.modules);
  const used = new Set<string>();
  const out: ExternalEvidence[] = [];
  const norm = (s: string) => s.replace(/\s+/g, "").replace(/\($/, "");
  for (const e of u.externals) {
    for (const p of proof.filter((x) => x.id === e.id)) {
      const signal = signals.find((s) => s.remote && s.file === p.file && norm(p.excerpt).includes(norm(s.call)));
      const from = signal && owner(signal.file);
      const site = signal && `${signal.file}:${signal.line}`;
      if (!signal || !from || !site || used.has(site)) continue;
      used.add(site);
      out.push({ id: e.id, from, signal });
      break;
    }
  }
  return out;
}

/**
 * A code box with no arrow pointing at it gets one from the module whose main file imports its main file directly (a
 * static dependency, not proof of the runtime path), within the outgoing-arrow cap.
 */
export function restoreInputs(graph: RepoGraph, imports: ImportGraph): RepoGraph {
  const byMain = new Map(graph.parts.filter((p) => p.main).map((p) => [p.main as string, p.id]));
  const links = imports.edges.map(([a, b]) => [byMain.get(a), byMain.get(b)] as const);
  const edges = graph.edges.map((e) => ({ ...e }));
  for (const p of graph.parts) {
    if (p.kind !== "code" || edges.some((e) => e.to === p.id)) continue;
    for (const [from, to] of links) {
      if (!from || to !== p.id || from === to || edges.some((e) => e.from === p.id && e.to === from)) continue;
      if (edges.filter((e) => e.from === from).length >= RULES.maxOut) continue;
      edges.push({ from, to: p.id, label: "imports", source: "code", weight: 1 });
      break;
    }
  }
  return { ...graph, edges };
}

const MAINTENANCE = /\b(?:diagnostics?|troubleshoot\w*|bug reports?|packaging|maintenance|package maintainer)\b/i;
const GENERIC_HELPER = /^(?:(?:shared|generic|common|internal|runtime) )?(?:utilit(?:y|ies)|helpers?)(?: support)?$/i;
const TEST_SUPPORT = /^(?:test runner|test client|testing adapter|test user|test utilities)$/i;

/**
 * For libraries and frameworks, the overview shows how the library works when called: documentation examples, test
 * support, maintenance tools and generic helpers leave it (unless they are what the project is about), and so does
 * anything left without a drawn arrow. Nothing is removed if that would leave no actor or fewer than 3 code boxes.
 */
export function pruneOverview(graph: RepoGraph, profile: Profile | null, signals?: Signal[]): { graph: RepoGraph; removed: { label: string; reason: string }[] } {
  if (!profile || !["library", "framework"].includes(profile.kind)) return { graph, removed: [] };
  const why = new Map<string, string>();
  const aboutMaintenance = MAINTENANCE.test(profile.operation);
  const aboutTesting = /\b(?:test|tests|testing|automation)\b/i.test(profile.operation);
  for (const p of graph.parts) {
    if (p.kind === "external" || (p.main && signals?.some((s) => s.file === p.main))) continue;
    if (p.paths.length && p.paths.every(isDocumentationSource)) why.set(p.id, "Documentation examples");
    else if (!aboutTesting && TEST_SUPPORT.test(p.label)) why.set(p.id, "Testing support");
    else if (!aboutMaintenance && (MAINTENANCE.test(p.label) || (p.kind === "actor" && MAINTENANCE.test(p.description)))) why.set(p.id, "Maintenance or diagnostics");
    else if (p.kind === "code" && GENERIC_HELPER.test(p.label) && !/\b(?:utilities|helpers)\b/i.test(profile.operation)) why.set(p.id, "General support files");
  }
  const visible = new Set(graph.edges.filter((e) => !e.secondary && !why.has(e.from) && !why.has(e.to)).flatMap((e) => [e.from, e.to]));
  for (const p of graph.parts) if (!(signals && p.kind === "code") && !why.has(p.id) && !visible.has(p.id)) why.set(p.id, "No visible connection");
  const parts = graph.parts.filter((p) => !why.has(p.id));
  if (!why.size || !parts.some((p) => p.kind === "actor") || parts.filter((p) => p.kind === "code").length < 3) return { graph, removed: [] };
  return {
    graph: {
      ...graph,
      parts,
      edges: graph.edges.filter((e) => !why.has(e.from) && !why.has(e.to)),
      groups: graph.groups.filter((g) => parts.some((p) => p.group === g.id)),
    },
    removed: graph.parts.filter((p) => why.has(p.id)).map((p) => ({ label: p.label, reason: why.get(p.id)! })),
  };
}
