import type { ReadStats } from "@/lib/db/repos";
import type { JsonRequest, LlmProvider } from "@/lib/llm/provider";
import { assignModules, candidateFiles } from "./candidates";
import { type RepoFacts, extractFacts } from "./facts";
import type { RepoGraph, RepoLayout } from "./graph";
import { aggregate, buildImportGraph, importedBy, prefixAssigner } from "./imports";
import { layoutGraph, layoutQuality } from "./layout";
import { type FinalFlow, MAP_SYSTEM, MapJsonSchema, buildGraph, checkFlows, mapPrompt } from "./map";
import { externalEvidence, provenChannels, pruneOverview, refineModules } from "./refine";
import { auditRuntime, connectRuntime, reachEntries, hostedFlows, runtimeFlows, runtimeGraph } from "./runtime";
import { ensureInterfaces } from "./rules";
import { collectSignals } from "./signals";
import { readSource } from "./source";
import { isSupporting } from "./supporting";
import { UNDERSTAND_LIMITS, UNDERSTAND_SYSTEM, type Understanding, UnderstandingJsonSchema, checkUnderstanding, understandPrompt } from "./understand";

/** The model's answer still failed the checks after the repair call. Retrying the same input won't help. */
export class RepoCheckError extends Error {}

/** What the model wrote beyond the diagram, checked by code (for the Overview, Structure and Flows tabs). */
export type RepoInsights = Omit<Understanding, "summary" | "modules" | "externals" | "flows"> & { flows: FinalFlow[] };

export type AnalysisResult = {
  graph: RepoGraph;
  layout: RepoLayout;
  notes: string[];
  readStats: ReadStats;
  model: string | null;
  facts: RepoFacts;
  insights: RepoInsights;
};

/**
 * Engine v2. Reads the repository with code first, then two model passes:
 * 1. the whole repository as one tarball (or, over 50 MB, the tree and key files);
 * 2. facts by code: languages, stack, entry points, routes, run commands, environment variables, health;
 * 3. the import graph by code;
 * 4. model pass 1 "understand": summary, actors, modules, how it works, flows, start here, folder and file notes...;
 * 5. model pass 2 "map": groups and arrows, typed and completed from the import graph by code;
 * 6. the layout.
 * Each model answer gets one repair call if it fails the checks, then the job fails with a clear reason.
 *
 * Engine v5 adds code intelligence around the passes: candidate files, code signals and a module budget go into pass 1;
 * files with real capabilities become main files or modules; each file belongs to one module; outside services proven
 * by a call site get their arrow from the code; boxes nothing points at get their import arrow; and libraries leave
 * documentation, test and maintenance parts out of the overview.
 */
export async function analyseRepo(
  repo: { owner: string; name: string; description: string | null; sha: string; skipOversized?: boolean },
  llm: LlmProvider,
  progress: (text: string) => Promise<void>,
): Promise<AnalysisResult> {
  const timings: Record<string, number> = {};
  let mark = Date.now();
  function stage(key: string) {
    const now = Date.now();
    timings[key] = now - mark;
    mark = now;
  }
  const src = await readSource(repo, progress);
  stage("source");

  await progress("Reading imports, entry points and the stack…");
  const facts = extractFacts(src);
  const imports = buildImportGraph(src.files);
  const runtime = (p: string) => !isSupporting(p);
  const popularity = importedBy(imports, runtime);
  const tree = { files: new Set(src.files.keys()), dirs: src.dirs, importedBy: popularity };

  await progress("Finding the code's capabilities…");
  const candidates = candidateFiles(src, imports);
  const signals = collectSignals(src, candidates.paths);

  await progress("Understanding the modules…");
  const understandUser = understandPrompt(repo, src, facts, imports, { candidates, signals });
  const depth = { runtimeFiles: candidates.paths.size, budget: candidates.budget };
  stage("prepare");
  const u = await askChecked(
    llm,
    { purpose: "repo_understand", system: UNDERSTAND_SYSTEM, user: understandUser, jsonSchema: UnderstandingJsonSchema, timeoutMs: 180_000 },
    (raw) => {
      const c = checkUnderstanding(raw, tree, depth);
      return c.ok ? { ok: true, value: { understanding: c.value, proof: c.proof }, advice: c.advice } : c;
    },
  );
  stage("understand");
  let understanding = u.value.understanding;

  // Capabilities found in the code become main files or modules; then each runtime file belongs to one module.
  const refined = refineModules(understanding, signals, UNDERSTAND_LIMITS.modules, true);
  const owned = assignModules(refined.modules, [...tree.files].filter(runtime), popularity);
  if (owned.length >= UNDERSTAND_LIMITS.minModules) understanding = { ...understanding, modules: owned };
  // An interface the project offers (MCP, HTTP API, CLI) but no module covers gets its entry module (engine v3).
  understanding = ensureInterfaces(understanding, tree.files, facts, UNDERSTAND_LIMITS.modules);
  const evidence = externalEvidence(understanding, signals, u.value.proof);
  understanding.externals = understanding.externals.filter((e) => evidence.some((x) => x.id === e.id));
  const channels = provenChannels(understanding.modules, signals);

  await progress("Drawing the diagram…");
  const assign = prefixAssigner(understanding.modules);
  const runtimeEdges = imports.edges.filter(([from, to]) => runtime(from) && runtime(to));
  const moduleImports = aggregate({ ...imports, edges: runtimeEdges }, assign);
  const entryModules = new Set(facts.entryPoints.filter((e) => e.kind !== "docker").map((e) => assign(e.file)).filter((x): x is string => !!x));
  stage("refine");
  const mapped = await askChecked(
    llm,
    { purpose: "repo_map", system: MAP_SYSTEM, user: mapPrompt(repo, understanding, moduleImports, facts, evidence), jsonSchema: MapJsonSchema, timeoutMs: 120_000 },
    (raw) => {
      const b = buildGraph(raw, understanding, moduleImports, entryModules, { evidence, channels });
      return b.ok ? { ok: true, value: b } : b;
    },
  );
  stage("map");
  const { stats } = mapped.value;
  const enriched = runtimeGraph(mapped.value.graph, understanding, signals, src);
  const pruned = pruneOverview(enriched, understanding.profile ?? null, signals);
  const connected = connectRuntime(reachEntries(pruned.graph, moduleImports), moduleImports, runtimeEdges);
  if (connected.parts.filter((p) => p.kind === "code").length < 2) throw new RepoCheckError("Too few connected runtime components.");
  const graph = connected;
  // Store paths and line numbers only. Fetch source text on explicit request.
  const byPair = new Map(graph.edges.map((e) => [e.from + ">" + e.to, e]));
  for (const [file, target] of runtimeEdges) {
    const edge = byPair.get(assign(file) + ">" + assign(target));
    if (edge?.source === "code" && !edge.evidence) edge.evidence = { kind: "import", file, target };
  }
  for (const x of evidence) {
    const e = byPair.get(x.from + ">" + x.id);
    if (e) e.evidence = { kind: "call", file: x.signal.file, line: x.signal.line };
  }

  stats.droppedParts += enriched.parts.length - graph.parts.length;
  stats.addedArrows += graph.edges.filter((e) => (e.label === "imports" || e.label === "indirect import") && !mapped.value.graph.edges.some((a) => a.from === e.from && a.to === e.to)).length;
  stats.codeArrows = graph.edges.filter((e) => e.source === "code").length;
  stats.inferredArrows = graph.edges.length - stats.codeArrows;
  stage("validate");
  console.info(
    `[repo] ${repo.owner}/${repo.name} profile ${understanding.profile?.kind ?? "-"} files ${candidates.paths.size} budget ${candidates.budget} modules ${understanding.modules.length} signals ${signals.length} added [${refined.added.join(", ")}] proven ${evidence.length} removed [${pruned.removed.map((x) => x.label).join(", ")}]`,
  );

  await progress("Laying out the diagram…");
  const layout = await layoutGraph(graph, true);
  const visible = { ...graph, edges: graph.edges.filter(e => !e.secondary) };
  const flows = runtimeFlows(visible, checkFlows(hostedFlows(visible, understanding.flows), visible));
  const audit = auditRuntime(graph, flows);
  const q = layoutQuality(graph, layout);
  console.info(`[repo] ${repo.owner}/${repo.name} layout ${layout.width}x${layout.height} aspect ${q.aspect.toFixed(2)} crossings ${q.crossings} through-boxes ${q.throughBoxes}`);
  stage("layout");
  const { profile, howItWorks, startHere, folders, files, stack, glossary } = understanding;
  return {
    graph,
    layout,
    notes: src.notes,
    readStats: { ...src.stats, ...audit, timings, repairs: u.repairs + mapped.repairs, importEdges: imports.edges.length, parsedFiles: imports.parsedFiles, ...stats, signals: signals.length, provenExternals: evidence.length },
    model: mapped.model ?? u.model,
    facts,
    insights: { actors: graph.parts.filter((p) => p.kind === "actor").map((p) => ({ id: p.id, label: p.label, description: p.description, kind: p.actorKind ?? "person" })), profile: profile ?? null, howItWorks, flows, startHere, folders, files, stack, glossary },
  };
}

/**
 * One model call, checked; if the answer fails the checks, one repair call with the problems; then a clear failure.
 * A valid answer with advice (worth improving, not wrong) also gets the repair call, but if the repair is worse (fails
 * the checks) the first answer is kept.
 */
async function askChecked<T>(
  llm: LlmProvider,
  req: Pick<JsonRequest, "purpose" | "system" | "user" | "jsonSchema" | "timeoutMs">,
  check: (raw: unknown) => { ok: true; value: T; advice?: string[] } | { ok: false; problems: string[] },
): Promise<{ value: T; repairs: number; model: string | null }> {
  const thinking = req.purpose === "repo_map" ? "none" : "low";
  let res = await llm.generateJson({ ...req, temperature: 0.2, thinking });
  let checked = check(res.data);
  const problems = checked.ok ? (checked.advice ?? []) : checked.problems;
  if (!problems.length && checked.ok) return { value: checked.value, repairs: 0, model: res.model ?? llm.model };
  const first = checked.ok ? { repairs: 1, value: checked.value, model: res.model ?? llm.model } : null;
  try {
    res = await llm.generateJson({
      ...req,
      user: `${req.user}\n\nYour previous answer had these problems:\n- ${problems.join("\n- ")}\n\nPrevious answer:\n${JSON.stringify(res.data).slice(0, 30_000)}\n\nReturn a corrected JSON.`,
      temperature: 0.1,
      thinking: "low",
    });
  } catch (error) {
    if (first) return first;
    throw error;
  }
  checked = check(res.data);
  if (checked.ok) return { value: checked.value, repairs: 1, model: res.model ?? llm.model };
  if (first) return first;
  throw new RepoCheckError(`The ${req.purpose === "repo_map" ? "diagram" : "analysis"} didn't check out: ${checked.problems.slice(0, 3).join("; ")}`);
}
