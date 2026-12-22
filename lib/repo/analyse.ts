import type { ReadStats } from "@/lib/db/repos";
import type { JsonRequest, LlmProvider } from "@/lib/llm/provider";
import { type RepoFacts, extractFacts } from "./facts";
import type { RepoGraph, RepoLayout } from "./graph";
import { aggregate, buildImportGraph, importedBy, prefixAssigner } from "./imports";
import { layoutGraph, layoutQuality } from "./layout";
import { type FinalFlow, MAP_SYSTEM, MapJsonSchema, buildGraph, mapPrompt } from "./map";
import { ensureInterfaces } from "./rules";
import { readSource } from "./source";
import { isSupporting } from "./supporting";
import { UNDERSTAND_LIMITS, UNDERSTAND_SYSTEM, type Understanding, UnderstandingJsonSchema, checkUnderstanding, understandPrompt } from "./understand";

/** The model's answer still failed the checks after the repair call. Retrying the same input won't help. */
export class RepoCheckError extends Error {}

/** What the model wrote beyond the diagram, checked by code (for the Overview, Structure and Flows tabs). */
export type RepoInsights = Omit<Understanding, "summary" | "modules" | "externals" | "flows"> & { flows: FinalFlow[] };

export type AnalysisResult = {
  graph: RepoGraph;
  layout: RepoLayout | null;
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
 */
export async function analyseRepo(
  repo: { owner: string; name: string; description: string | null; sha: string },
  llm: LlmProvider,
  progress: (text: string) => Promise<void>,
): Promise<AnalysisResult> {
  const src = await readSource(repo, progress);

  await progress("Reading imports, entry points and the stack…");
  const facts = extractFacts(src);
  const imports = buildImportGraph(src.files);
  const runtime = (p: string) => !isSupporting(p);
  const popularity = importedBy(imports, runtime);
  const tree = { files: new Set(src.files.keys()), dirs: src.dirs, importedBy: popularity };

  await progress("Understanding the modules…");
  const understandUser = understandPrompt(repo, src, facts, imports);
  const u = await askChecked(llm, { purpose: "repo_understand", system: UNDERSTAND_SYSTEM, user: understandUser, jsonSchema: UnderstandingJsonSchema, timeoutMs: 180_000 }, (raw) => {
    const c = checkUnderstanding(raw, tree);
    return c.ok ? { ok: true, value: c.value } : c;
  });

  // An interface the project offers (MCP, HTTP API, CLI) but no module covers gets its entry module (engine v3).
  u.value = ensureInterfaces(u.value, tree.files, facts, UNDERSTAND_LIMITS.modules);

  await progress("Drawing the diagram…");
  const assign = prefixAssigner(u.value.modules);
  const moduleImports = aggregate({ ...imports, edges: imports.edges.filter(([from, to]) => runtime(from) && runtime(to)) }, assign);
  const entryModules = new Set(facts.entryPoints.filter((e) => e.kind !== "docker").map((e) => assign(e.file)).filter((x): x is string => !!x));
  const mapped = await askChecked(llm, { purpose: "repo_map", system: MAP_SYSTEM, user: mapPrompt(repo, u.value, moduleImports, facts), jsonSchema: MapJsonSchema, timeoutMs: 120_000 }, (raw) => {
    const b = buildGraph(raw, u.value, moduleImports, entryModules);
    return b.ok ? { ok: true, value: b } : b;
  });
  const { graph, flows, stats } = mapped.value;

  await progress("Laying out the diagram…");
  let layout: RepoLayout | null = null;
  try {
    layout = await layoutGraph(graph);
    const q = layoutQuality(graph, layout);
    console.info(`[repo] ${repo.owner}/${repo.name} layout ${layout.width}x${layout.height} aspect ${q.aspect.toFixed(2)} crossings ${q.crossings} through-boxes ${q.throughBoxes}`);
  } catch (err) {
    console.error("[repo] layout failed:", (err as Error).message);
  }

  const { actors, howItWorks, startHere, folders, files, stack, glossary } = u.value;
  return {
    graph,
    layout,
    notes: src.notes,
    readStats: { ...src.stats, importEdges: imports.edges.length, parsedFiles: imports.parsedFiles, ...stats },
    model: mapped.model ?? u.model,
    facts,
    insights: { actors, howItWorks, flows, startHere, folders, files, stack, glossary },
  };
}

/** One model call, checked; if the answer fails the checks, one repair call with the problems; then a clear failure. */
async function askChecked<T>(
  llm: LlmProvider,
  req: Pick<JsonRequest, "purpose" | "system" | "user" | "jsonSchema" | "timeoutMs">,
  check: (raw: unknown) => { ok: true; value: T } | { ok: false; problems: string[] },
): Promise<{ value: T; model: string | null }> {
  let res = await llm.generateJson({ ...req, temperature: 0.2, thinking: "low" });
  let checked = check(res.data);
  if (!checked.ok) {
    res = await llm.generateJson({
      ...req,
      user: `${req.user}\n\nYour previous answer had these problems:\n- ${checked.problems.join("\n- ")}\n\nPrevious answer:\n${JSON.stringify(res.data).slice(0, 30_000)}\n\nReturn a corrected JSON.`,
      temperature: 0.1,
      thinking: "low",
    });
    checked = check(res.data);
    if (!checked.ok) throw new RepoCheckError(`The ${req.purpose === "repo_map" ? "diagram" : "analysis"} didn't check out: ${checked.problems.slice(0, 3).join("; ")}`);
  }
  return { value: checked.value, model: res.model ?? llm.model };
}
