import { describe, expect, it, vi } from "vitest";
import { assignModules, candidateFiles, moduleBudget } from "@/lib/repo/candidates";
import type { RepoGraph } from "@/lib/repo/graph";
import { buildGraph, isIdentifier } from "@/lib/repo/map";
import { externalEvidence, pruneOverview, refineModules, restoreInputs } from "@/lib/repo/refine";
import { anchors, collectSignals } from "@/lib/repo/signals";
import type { SourceFile } from "@/lib/repo/source";
import { checkUnderstanding, type Understanding } from "@/lib/repo/understand";

const files = (o: Record<string, string>) => ({ files: new Map<string, SourceFile>(Object.entries(o).map(([path, text]) => [path, { path, size: text.length, text }])) });

/** A small Express-like project: an app that wires middleware and a router, a router, a view engine, an HTTP client. */
const EXPRESS = {
  "lib/express.js": "var proto = require('./application');\nexports = module.exports = createApplication;\nfunction createApplication() { return app; }\n",
  "lib/application.js": "// app.use( in a comment\nvar http = require('http');\napp.use = function use(fn) {}\napp.listen = function listen() {\n  var server = http.createServer(this);\n}\nvar View = require('./view');\n",
  "lib/router.js": "function Router() {}\nRouter.prototype.handle = function () {}\nvar r = new Router();\n",
  "lib/view.js": "function View(name) {}\nmodule.exports = View;\n",
  "lib/notify.js": "function notify(url) { return fetch(url); }\n",
  "lib/utils.js": "exports.flatten = function () {}\n",
  "examples/hello.js": "var app = express();\napp.listen(3000);\n",
  "docs_src/tutorial.py": "app = FastAPI()\n",
  "test/app.test.js": "app.use(x)\n",
  "README.md": "# Express",
};

describe("code signals", () => {
  const src = files(EXPRESS);
  const cand = candidateFiles(src, { edges: [["lib/express.js", "lib/application.js"]], languages: [], parsedFiles: 1 });
  const signals = collectSignals(src, cand.paths);

  it("reads only runtime code: no tests, examples, docs sources or READMEs", () => {
    expect([...cand.paths].sort()).toEqual(["lib/application.js", "lib/express.js", "lib/notify.js", "lib/router.js", "lib/utils.js", "lib/view.js"]);
    expect(cand.budget).toBe(moduleBudget(6));
    expect(cand.hints.some((h) => h.includes('"lib/express.js"') && h.includes("lib/application.js"))).toBe(true);
  });

  it("finds roles and remote calls on code lines, not in comments", () => {
    const app = signals.filter((s) => s.file === "lib/application.js");
    expect(app.map((s) => s.role).sort()).toEqual(["HTTP server", "Middleware"]);
    expect(app.find((s) => s.role === "Middleware")!.line).toBe(3);
    expect(signals.find((s) => s.file === "lib/router.js")?.role).toBe("Routing");
    expect(signals.find((s) => s.file === "lib/view.js")?.role).toBe("View rendering");
    expect(signals.find((s) => s.file === "lib/notify.js")).toMatchObject({ role: "HTTP", remote: true, call: "fetch(" });
  });

  it("ranks files with several roles first and ignores middleware-only files", () => {
    const a = anchors([...signals, { file: "lib/mw.js", line: 1, role: "Middleware", call: "app.use(", remote: false }]);
    expect(a[0]).toEqual(["lib/application.js", ["Middleware", "HTTP server"]]);
    expect(a.some(([f]) => f === "lib/mw.js")).toBe(false);
  });

  it("ignores look-alikes: a fetch method, a session dictionary, examples and mock servers", () => {
    const tricky = files({
      "src/hono-base.ts": "class Hono {\n  fetch = (req) => this.dispatch(req)\n  go() { return this.fetch(req) }\n}\n",
      "src/flask/helpers.py": "def get_flashed():\n    flashes = session.get('_flashes')\n",
      "src/client.ts": "export const call = (u) => fetch(u)\n",
      "_examples/hello/main.go": "func main() { http.ListenAndServe(\":3000\", r) }\n",
      "tools/mock_remote_ocr/server.py": "uvicorn.run(app)\n",
    });
    const cand = candidateFiles(tricky, { edges: [], languages: [], parsedFiles: 0 });
    expect([...cand.paths].sort()).toEqual(["src/client.ts", "src/flask/helpers.py", "src/hono-base.ts"]);
    const found = collectSignals(tricky, cand.paths);
    expect(found.map((x) => `${x.file} ${x.role}`)).toEqual(["src/client.ts HTTP"]);
  });

  it("finds Go and class-style routers and middleware", () => {
    const go = files({
      "mux.go": "package chi\ntype Mux struct {\n}\nfunc (mx *Mux) Use(middlewares ...func(http.Handler) http.Handler) {\n}\n",
      "lib/application.js": "module.exports = class Application {\n  use(fn) {\n    this.middleware.push(fn)\n  }\n}\n",
    });
    expect(collectSignals(go, ["mux.go", "lib/application.js"]).map((x) => `${x.file} ${x.role}`)).toEqual([
      "lib/application.js Middleware",
      "mux.go Routing",
      "mux.go Middleware",
    ]);
  });

  it("scales the module budget with the code, between 4 and 16", () => {
    expect([moduleBudget(3), moduleBudget(20), moduleBudget(49), moduleBudget(500)]).toEqual([4, 9, 14, 16]);
  });
});

const mod = (id: string, paths: string[], main: string | null = paths[0], layer: "entry" | "core" | "engine" | "data" = "core") => ({ id, label: id, layer, main, paths, description: id, fileCount: 1 });
const understanding = (modules: Understanding["modules"], externals: Understanding["externals"] = []): Understanding => ({
  summary: "s",
  actors: [{ id: "dev", label: "Node app", kind: "program", description: "imports it" }],
  modules,
  externals,
  howItWorks: [],
  flows: [],
  startHere: [],
  folders: [],
  files: [],
  stack: [],
  glossary: [],
});

describe("module ownership", () => {
  it("gives each file to one module: a file claim beats a folder, a narrower folder beats its parent", () => {
    const out = assignModules(
      [mod("all", ["src/"], "src/index.ts"), mod("routing", ["src/router/"]), mod("app", ["src/app.ts"]), mod("helpers", ["src/utils/"])],
      ["src/index.ts", "src/app.ts", "src/router/index.ts", "src/router/layer.ts", "src/utils/x.ts", "src/utils/y.ts"],
      new Map([["src/router/layer.ts", 3]]),
    );
    expect(out.map((m) => [m.id, m.fileCount])).toEqual([["all", 1], ["routing", 2], ["app", 1]]);
    // "routing" had no main file: the most imported file it owns.
    expect(out.find((m) => m.id === "routing")!.main).toBe("src/router/layer.ts");
  });
});

describe("capability files", () => {
  const signals = collectSignals(files(EXPRESS), Object.keys(EXPRESS).filter((p) => p.startsWith("lib/")));

  it("moves a capability file to main over a re-export, adds an unowned one, and puts servers in the entry layer", () => {
    const u = understanding([mod("factory", ["lib/express.js"]), mod("runtime", ["lib/application.js", "lib/router.js"], "lib/router.js"), mod("pkg", ["lib/index.js", "lib/view.js"], "lib/index.js")]);
    const { modules, added } = refineModules(u, signals, 6);
    expect(modules.find((m) => m.id === "pkg")!.main).toBe("lib/view.js");
    // lib/application.js is in "runtime", whose main is real code: it stays.
    expect(modules.find((m) => m.id === "runtime")!.main).toBe("lib/router.js");
    expect(added).toEqual([]);
    const lone = refineModules(understanding([mod("factory", ["lib/express.js"]), mod("router", ["lib/router.js"])]), signals, 6);
    expect(lone.added).toEqual(["Middleware & HTTP server", "View rendering"]);
    expect(lone.modules.find((m) => m.main === "lib/application.js")!.layer).toBe("entry");
    // The original understanding is untouched.
    expect(u.modules.find((m) => m.id === "pkg")!.main).toBe("lib/index.js");
  });

  it("makes one module for sibling files with the same role (several routers), not one box each", () => {
    const routers = ["linear", "trie", "pattern"].map((r) => ({ file: `src/router/${r}-router/router.ts`, line: 1, role: "Routing", call: "class LinearRouter", remote: false }));
    const out = refineModules(understanding([mod("app", ["src/hono.ts"]), mod("ctx", ["src/context.ts"])]), routers, 8);
    expect(out.added).toEqual(["Routing"]);
    expect(out.modules.at(-1)!.paths).toHaveLength(3);
  });

  it("adds nothing past the budget", () => {
    expect(refineModules(understanding([mod("a", ["lib/express.js"]), mod("b", ["lib/router.js"])]), signals, 2).added).toEqual([]);
  });
});

describe("outside services backed by call sites", () => {
  const signals = collectSignals(files(EXPRESS), ["lib/notify.js", "lib/application.js"]);
  const u = understanding([mod("notify", ["lib/notify.js"]), mod("app", ["lib/application.js"])], [
    { id: "hooks", label: "Webhook server", description: "" },
    { id: "npm", label: "npm registry", description: "" },
  ]);

  it("accepts only proof that matches a remote signal in a module's file", () => {
    const ev = externalEvidence(u, signals, [
      { id: "hooks", file: "lib/notify.js", excerpt: "fetch(" },
      { id: "npm", file: "lib/application.js", excerpt: "fetch(" },
    ]);
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ id: "hooks", from: "notify", signal: { line: 1 } });
  });

  it("draws the proven call from the calling module, typed as code, before the model's arrows", () => {
    const ev = externalEvidence(u, signals, [{ id: "hooks", file: "lib/notify.js", excerpt: "fetch(" }]);
    const raw = { groups: [{ id: "g", label: "Runtime", layer: "core" }], placements: [], edges: [{ from: "app", to: "notify", label: "SecurityScopes" }] };
    const b = buildGraph(raw, u, new Map(), new Set(), { evidence: ev });
    if (!b.ok) throw new Error(b.problems.join());
    expect(b.graph.edges.find((e) => e.to === "hooks")).toMatchObject({ from: "notify", source: "code", label: "sends requests" });
    // A bare identifier is never a label.
    expect(b.graph.edges.find((e) => e.from === "app" && e.to === "notify")!.label).toBe("uses");
  });

  it("tells identifiers from verb phrases", () => {
    expect(["APIKey", "get_openapi", "SecurityScopes", "app.use()"].every(isIdentifier)).toBe(true);
    expect(["creates router", "imports", "dispatches", "HTTP"].some(isIdentifier)).toBe(false);
  });
});

describe("checking pass 1 (engine v5)", () => {
  const repo = { files: new Set(["a.py", "b.py", "c.py", "d.py"]), dirs: new Set<string>(), importedBy: new Map() };
  const raw = {
    summary: "s",
    profile: { kind: "library", operation: "sends requests", style: "session and adapters" },
    proof: [{ id: "api", file: "./b.py", excerpt: "requests.get(" }, { id: "ghost", file: "b.py", excerpt: "x(" }],
    actors: [{ id: "dev", label: "Python app", kind: "program", description: "" }],
    modules: ["a", "b", "c"].map((x) => ({ id: x, label: x, layer: "core", main: `${x}.py`, paths: [`${x}.py`], description: x })),
    externals: [{ id: "api", label: "Remote API", description: "" }],
    howItWorks: [{ heading: "h", bullets: ["b"] }],
    flows: [],
    startHere: [],
    folders: [],
    files: [],
    stack: [],
    glossary: [],
  };

  it("bounds optional prose without rejecting the architecture or masking invalid modules", () => {
    const howItWorks = Array.from({length: 12}, () => ({heading: "Process", bullets: Array(15).fill("Step")}));
    const result = checkUnderstanding({...raw, howItWorks}, repo);
    expect(result.ok && result.value.howItWorks).toHaveLength(5);
    expect(result.ok && result.value.howItWorks[0].bullets).toHaveLength(4);
    expect(checkUnderstanding({...raw, howItWorks, modules: []}, repo).ok).toBe(false);
  });

  it("keeps the profile and only proof for real externals and files", () => {
    const c = checkUnderstanding(raw, repo);
    if (!c.ok) throw new Error(c.problems.join());
    expect(c.value.profile).toEqual(raw.profile);
    expect(c.proof).toEqual([{ id: "api", file: "b.py", excerpt: "requests.get(" }]);
    expect(c.advice).toEqual([]);
  });

  it("accepts answers without a profile (older models, the mock)", () => {
    const c = checkUnderstanding({ ...raw, profile: undefined, proof: undefined }, repo);
    expect(c.ok && c.value.profile === null && c.proof.length === 0).toBe(true);
  });

  it("advises more modules for a sizeable code base, without failing", () => {
    const c = checkUnderstanding(raw, repo, { runtimeFiles: 60, budget: 16 });
    expect(c.ok && c.advice.length === 1 && c.advice[0].includes("aim for about 16")).toBe(true);
  });
});

const graph = (over: Partial<RepoGraph> = {}): RepoGraph => ({
  summary: "s",
  howItWorks: [],
  groups: [
    { id: "actors", label: "Users", kind: "actor", layer: "actor" },
    { id: "core", label: "Core", kind: "code", layer: "core" },
  ],
  parts: [
    { id: "dev", label: "Python app", group: "actors", kind: "actor", description: "", paths: [] },
    ...["api", "session", "adapters", "auth"].map((id) => ({ id, label: id, group: "core", kind: "code", description: "", paths: [`${id}.py`], main: `${id}.py` })),
  ],
  edges: [
    { from: "dev", to: "api", label: "uses" },
    { from: "api", to: "session", label: "creates" },
    { from: "session", to: "adapters", label: "sends" },
  ],
  ...over,
});

describe("arrows into boxes nothing points at", () => {
  it("come from the module whose main file imports it", () => {
    const g = restoreInputs(graph(), { edges: [["session.py", "auth.py"], ["auth.py", "api.py"]], languages: [], parsedFiles: 2 });
    expect(g.edges.at(-1)).toEqual({ from: "session", to: "auth", label: "imports", source: "code", weight: 1 });
    expect(g.edges).toHaveLength(4);
  });
});

describe("library overviews", () => {
  const profile = { kind: "library" as const, operation: "sends HTTP requests", style: "sessions" };
  it("leave out maintenance parts and parts without a drawn arrow", () => {
    const g = graph();
    g.parts.push({ id: "help", label: "Bug report diagnostics", group: "core", kind: "code", description: "", paths: ["help.py"] });
    g.edges.push({ from: "help", to: "api", label: "reports" }, { from: "session", to: "auth", label: "signs", secondary: true });
    const out = pruneOverview(g, profile);
    expect(out.removed).toEqual([
      { label: "auth", reason: "No visible connection" },
      { label: "Bug report diagnostics", reason: "Maintenance or diagnostics" },
    ]);
    expect(out.graph.edges.some((e) => e.from === "help" || e.to === "auth")).toBe(false);
  });

  it("change nothing for services, or when too little would be left", () => {
    expect(pruneOverview(graph(), { ...profile, kind: "service" }).removed).toEqual([]);
    const tiny = graph({ edges: [{ from: "dev", to: "api", label: "uses" }] });
    expect(pruneOverview(tiny, profile).removed).toEqual([]);
  });
});

// The whole engine v5 path with a scripted model: the repository read is replaced, everything else is real.
vi.mock("@/lib/repo/source", () => ({
  readSource: async () => {
    const f = files(EXPRESS).files;
    const entries = [...f.keys()].map((path) => ({ path, type: "blob" as const, size: 1 }));
    return { mode: "tarball", entries, files: f, dirs: new Set(["lib", "examples", "docs_src", "test"]), lastCommitAt: null, notes: [], stats: { treeEntries: entries.length, treeSkipped: 0, treeCut: 0, treeTruncatedByGitHub: false, keyFiles: f.size, keyFileBytes: 0 } };
  },
}));

describe("analyseRepo (engine v5)", () => {
  it("feeds code evidence to the model and applies the code rules to its answers", async () => {
    const { analyseRepo } = await import("@/lib/repo/analyse");
    const prompts: Record<string, string[]> = { repo_understand: [], repo_map: [] };
    const llm = {
      name: "script",
      model: "script-1",
      async generateJson(req: { purpose: string; user: string }) {
        prompts[req.purpose].push(req.user);
        if (req.purpose === "repo_understand") {
          return {
            data: {
              summary: "A web framework.",
              profile: { kind: "framework", operation: "handles HTTP requests through middleware", style: "middleware pipeline" },
              proof: [{ id: "hooks", file: "lib/notify.js", excerpt: "fetch(" }],
              actors: [{ id: "client", label: "HTTP client", kind: "program", description: "sends requests" }],
              modules: [
                { id: "factory", label: "Application factory", layer: "entry", main: "lib/express.js", paths: ["lib/express.js"], description: "creates apps" },
                { id: "app", label: "Application", layer: "core", main: "lib/application.js", paths: ["lib/application.js"], description: "the app" },
                { id: "router", label: "Router", layer: "core", main: "lib/router.js", paths: ["lib/router.js"], description: "routes" },
                { id: "notify", label: "Notifier", layer: "engine", main: "lib/notify.js", paths: ["lib/notify.js"], description: "calls hooks" },
              ],
              externals: [{ id: "hooks", label: "Webhook server", description: "" }],
              howItWorks: [{ heading: "Requests", bullets: ["go through middleware"] }],
              flows: [{ title: "Handling a request", steps: [{ part: "client", file: null, action: "sends" }, { part: "app", file: null, action: "handles" }, { part: "router", file: null, action: "routes" }] }],
              startHere: [],
              folders: [],
              files: [],
              stack: [],
              glossary: [],
            },
            tokensIn: 1,
            tokensOut: 1,
            ms: 1,
          };
        }
        return {
          data: {
            groups: [{ id: "pipeline", label: "Request pipeline", layer: "core" }],
            placements: [],
            edges: [
              { from: "client", to: "app", label: "sends requests" },
              { from: "factory", to: "app", label: "creates app" },
              { from: "app", to: "router", label: "dispatches requests" },
            ],
          },
          tokensIn: 1,
          tokensOut: 1,
          ms: 1,
        };
      },
    };
    const result = await analyseRepo({ owner: "x", name: "express", description: null, sha: "abc" }, llm as never, async () => {});

    // Pass 1 saw the budget, the candidate files and both kinds of signal; nothing from tests, examples or docs.
    const p1 = prompts.repo_understand[0];
    expect(p1).toContain("Module budget (from code, for 6 runtime code files)");
    expect(p1).toContain("lib/application.js: Middleware, HTTP server");
    expect(p1).toContain("lib/notify.js:1 HTTP: fetch(");
    expect(p1).not.toContain("examples/hello.js:");
    // Pass 2 saw the profile and the proven call.
    expect(prompts.repo_map[0]).toContain("Profile: framework; middleware pipeline");
    expect(prompts.repo_map[0]).toContain("notify -> hooks at lib/notify.js:1");

    const ids = result.graph.parts.map((p) => p.id);
    // The view engine had no module: it got one from its signal.
    expect(result.graph.parts.find((p) => p.main === "lib/view.js")?.label).toBe("View rendering");
    // The proven outside call is drawn from the code.
    expect(result.graph.edges.find((e) => e.to === "hooks")).toMatchObject({ from: "notify", source: "code" });
    expect(ids).toContain("hooks");
    expect(result.insights.profile?.kind).toBe("framework");
    expect(result.readStats).toMatchObject({ provenExternals: 1 });
    const server = result.graph.parts.find((p) => p.boundary === "environment");
    expect(server?.label).toBe("HTTP server");
    expect(result.graph.edges.filter((e) => e.from === "client").map((e) => e.to)).toEqual([server!.id]);
    expect(result.insights.flows[0]?.steps.map((s) => s.part)).toEqual(["client", server!.id, "app", "router"]);
    expect(result.layout).not.toBeNull();
  }, 30_000);
});
