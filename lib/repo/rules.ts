import type { RepoFacts } from "./facts";
import type { RepoEdge, RepoPart } from "./graph";
import { baseName } from "./layoutText";
import { isSupporting } from "./supporting";
import type { Understanding } from "./understand";

/**
 * Engine v3 rules that keep the diagram honest and readable, applied by code around the two model passes:
 * - utility folders (utils, common, helpers, shared...) are never boxes on their own;
 * - an interface the project offers (CLI, HTTP API, MCP server) has an entry box when its files exist;
 * - each actor points at the entry that matches how it uses the project (API client -> API server...);
 * - every box has an arrow; outside services with none are connected to the module that names them, or dropped;
 * - normally at most 5 arrows leave a box, and only its 3 strongest are drawn until it is hovered or selected.
 */

export const RULES = { maxOut: 5, shownOut: 3 } as const;

const UTIL_NAMES = new Set(["util", "utils", "utilities", "common", "commons", "helper", "helpers", "shared", "misc"]);
const stem = (p: string) => baseName(p).replace(/\.[a-z0-9]+$/i, "").toLowerCase();

/** A module made only of utility folders or files ("common/", "utils.py", "helpers/"). "common/runner/" is not. */
export function isUtilityModule(paths: string[]): boolean {
  return paths.length > 0 && paths.every((p) => UTIL_NAMES.has(stem(p)));
}

/** How someone reaches the project. */
export type Channel = "mcp" | "cli" | "http" | "web" | "library";

const ACTOR_CHANNELS: [Channel, RegExp][] = [
  ["mcp", /\bmcp\b|model context protocol|ai agent|\bagent\b|claude|cursor|copilot/i],
  ["cli", /\bcli\b|command[- ]line|terminal|shell|\bops\b|operator/i],
  ["http", /\bapi client\b|\bhttp\b|\brest\b|\bwebhook|\bclient app|\bservice client|\bintegrat/i],
  ["web", /\bbrowser\b|\bweb user\b|\bvisitor\b|\bend user\b|\bshopper\b|\bcustomer\b/i],
  ["library", /\bcaller\b|\blibrary\b|\bsdk\b|\bimport|\bdeveloper\b|\bpython\b|\bnode\.?js\b|\bgo program\b|\bjava app/i],
];
const MODULE_CHANNELS: [Channel, RegExp][] = [
  ["mcp", /\bmcp\b|mcp[_-]|[_-]mcp/i],
  ["cli", /\bcli\b|cli\.|[_-]cli|command[- ]line|\bcommands?\b|console|__main__/i],
  ["http", /\bhttp\b|\brest\b|api[ _-]?server|\bserver\b|server\.|\bendpoints?\b|\broutes?\b|\brouter\b|fastapi|flask|express|controller|app\.py$/i],
  ["web", /\bweb\b|\bui\b|frontend|\bpages?\b|\bapp router\b|components|\bview/i],
  ["library", /\bsdk\b|\blibrary\b|public api|keyword api|\bclient\b|__init__\.py$|index\.(ts|js)$/i],
];

export function actorChannel(a: { label: string; description: string }): Channel | null {
  const text = `${a.label} ${a.description}`;
  return ACTOR_CHANNELS.find(([, re]) => re.test(a.label))?.[0] ?? ACTOR_CHANNELS.find(([, re]) => re.test(text))?.[0] ?? null;
}

export function moduleChannels(m: { label: string; main: string | null; paths: string[] }): Set<Channel> {
  const text = [m.label, m.main ?? "", ...m.paths.slice(0, 3)].join(" ");
  return new Set(MODULE_CHANNELS.filter(([, re]) => re.test(text)).map(([c]) => c));
}

/**
 * The module an actor should point at: a module the code signals prove serves its channel, else one whose names
 * suggest it; the entry-layer one first.
 */
export function entryFor(
  actor: { label: string; description: string },
  modules: Understanding["modules"],
  /** Engine v5: channels proven by code signals (the module that creates the HTTP server...), preferred over names. */
  proven?: Map<string, Set<Channel>>,
): string | null {
  const ch = actorChannel(actor);
  if (!ch) return null;
  const sure = modules.filter((m) => proven?.get(m.id)?.has(ch));
  const fits = sure.length ? sure : modules.filter((m) => moduleChannels(m).has(ch));
  return (fits.find((m) => m.layer === "entry") ?? fits[0])?.id ?? null;
}

const MENTIONS: Record<Exclude<Channel, "web" | "library">, RegExp> = {
  mcp: /\bmcp\b|model context protocol/i,
  http: /\bhttp api\b|\brest api\b|\bhttp server\b|\bapi server\b|\bweb api\b|\bhttp\b/i,
  cli: /\bcli\b|command[- ]line/i,
};
const LABEL: Record<keyof typeof MENTIONS, string> = { mcp: "MCP server", http: "API server", cli: "CLI" };
const FILE_HINT: Record<keyof typeof MENTIONS, RegExp> = {
  mcp: /(^|[/_.-])mcp([/_.-]|$)/i,
  http: /(^|[/_.-])(api[_-]?server|server|app|main|routes?|router|http_api|rest_api)\.(py|ts|js|go|java|rb)$/i,
  cli: /(^|[/_.-])(cli|__main__|main|commands?)\.(py|ts|js|go|rs)$/i,
};
const CODE_FILE = /\.(py|ts|tsx|js|mjs|go|rs|java|kt|rb|php|cs)$/;

/**
 * An interface the project clearly offers (mentioned in the summary or found as an entry point) but that no module
 * covers gets an entry module made from its files, so "MCP client -> MCP server" can be drawn. Nothing is invented:
 * without a matching runtime file, nothing is added.
 */
export function ensureInterfaces(u: Understanding, files: Iterable<string>, facts: Pick<RepoFacts, "entryPoints" | "routes">, maxModules: number): Understanding {
  const modules = [...u.modules];
  const ids = new Set([...modules.map((m) => m.id), ...u.actors.map((a) => a.id), ...u.externals.map((e) => e.id)]);
  const runtime = [...files].filter((f) => CODE_FILE.test(f) && !isSupporting(f));
  const text = `${u.summary} ${u.actors.map((a) => `${a.label} ${a.description}`).join(" ")}`;
  const covered = (ch: Channel) => modules.some((m) => moduleChannels(m).has(ch));
  const owned = (f: string) => modules.some((m) => m.paths.some((p) => f === p || f.startsWith(p)));

  for (const ch of ["mcp", "http", "cli"] as const) {
    if (modules.length >= maxModules || covered(ch)) continue;
    if (ch === "cli" && u.profile?.kind === "library" && !MENTIONS.cli.test(text)) continue;
    const fromFacts =
      ch === "http" ? (facts.routes[0]?.file ?? facts.entryPoints.find((e) => e.kind === "server")?.file) : ch === "cli" ? facts.entryPoints.find((e) => e.kind === "cli")?.file : undefined;
    if (!fromFacts && !MENTIONS[ch].test(text)) continue;
    const file =
      (fromFacts && runtime.includes(fromFacts) ? fromFacts : null) ??
      runtime
        .filter((f) => FILE_HINT[ch].test(f) && (ch !== "http" || /server|api|route|app/i.test(f)))
        .sort((a, b) => Number(owned(a)) - Number(owned(b)) || a.split("/").length - b.split("/").length || a.localeCompare(b))[0];
    if (!file) continue;
    let id = ch === "http" ? "api-server" : ch === "mcp" ? "mcp-server" : "cli";
    while (ids.has(id)) id += "-entry";
    ids.add(id);
    modules.push({
      id,
      label: LABEL[ch],
      layer: "entry",
      main: file,
      paths: [file],
      description: ch === "mcp" ? "Serves the project's actions to AI agents over the Model Context Protocol." : ch === "http" ? "Serves the project over HTTP." : "The command-line entry point.",
      fileCount: 1,
    });
  }
  return modules.length === u.modules.length ? u : { ...u, modules };
}

const GENERIC = new Set(["service", "services", "server", "servers", "api", "apis", "provider", "providers", "runtime", "endpoint", "endpoints", "remote", "external", "the", "and", "for", "client", "platform", "cloud", "engine"]);
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !GENERIC.has(w));

/**
 * The code module that most likely calls an outside service: the most words of the service's name ("Appium",
 * "OCR", "LLM") found in the module's name, description and paths. Null when nothing names it.
 */
export function callerOf(external: { label: string; description: string }, modules: Pick<RepoPart, "id" | "label" | "description" | "paths" | "main">[]): string | null {
  const want = words(external.label);
  if (!want.length) return null;
  let best: { id: string; score: number } | null = null;
  for (const m of modules) {
    const hay = `${m.label} ${m.description} ${m.main ?? ""} ${m.paths.join(" ")}`.toLowerCase();
    const score = want.filter((w) => hay.includes(w)).length;
    if (score && (!best || score > best.score)) best = { id: m.id, score };
  }
  return best?.id ?? null;
}

/** Keep directed runtime handoffs visible before ranking high-volume support imports.
 * Only promote existing connections. A verb alone never creates a new edge. */
export function protectHandoffs(edges: RepoEdge[], parts: RepoPart[]) {
  const byId = new Map(parts.map((p) => [p.id, p]));
  for (const e of edges) {
    const target = byId.get(e.to);
    if (!target || e.source !== "code") continue;
    const action = e.label.trim();
    const runtimeVerb = /^(?:dispatch(?:es)?|rout(?:e|es)|delegates?|forwards?|sends?|executes?|invokes?|runs?|handles?)\b/i;
    const operation = /\b(?:dispatch|requests?|handler|routes?|router|routing|adapters?|transport|execution|send|actions?|steps?|middleware|pipeline|commands?)\b/i;
    if (runtimeVerb.test(action) && operation.test(action + " " + target.label)) e.primary = true;
  }
}

/** Strength of an arrow, for choosing which ones a box keeps and shows: imports first, then the model's order. */
const strength = (e: RepoEdge) => (e.primary ? 10000 : 0) + (e.source === "code" ? 1000 + (e.weight ?? 1) : 0);

/**
 * Primary paths are always shown. Normally at most RULES.maxOut arrows leave each box (weakest dropped), and only its RULES.shownOut strongest are drawn by
 * default; the rest are marked secondary (shown on hover or selection). Every box keeps at least one drawn arrow.
 */
export function capArrows(edges: RepoEdge[], actorIds: Set<string>): { edges: RepoEdge[]; dropped: number } {
  const byFrom = new Map<string, RepoEdge[]>();
  for (const e of edges) byFrom.set(e.from, [...(byFrom.get(e.from) ?? []), e]);
  const keep = new Set<RepoEdge>();
  const shown = new Set<RepoEdge>();
  for (const [from, list] of byFrom) {
    const ranked = [...list].sort((a, b) => strength(b) - strength(a) || list.indexOf(a) - list.indexOf(b));
    const protectedCount = ranked.filter((e) => e.primary).length;
    ranked.slice(0, Math.max(protectedCount, RULES.maxOut)).forEach((e) => keep.add(e));
    ranked.slice(0, Math.max(protectedCount, actorIds.has(from) ? RULES.maxOut : RULES.shownOut)).forEach((e) => shown.add(e));
  }
  const kept = edges.filter((e) => keep.has(e));
  // A box whose every arrow would be hidden shows its strongest one.
  const ends = new Set(kept.flatMap((e) => [e.from, e.to]));
  for (const id of ends) {
    const mine = kept.filter((e) => e.from === id || e.to === id);
    if (!mine.some((e) => shown.has(e))) shown.add([...mine].sort((a, b) => strength(b) - strength(a))[0]);
  }
  return {
    edges: kept.map((e) => (shown.has(e) ? { ...e, secondary: undefined } : { ...e, secondary: true })),
    dropped: edges.length - kept.length,
  };
}
