// Engine v2, checking the model's two answers: pass 1 (modules, paths, supporting files, main files) and pass 2
// (groups, arrows typed from the import graph, added links, actors, flows).
import { describe, expect, it } from "vitest";
import { buildGraph, checkFlows } from "@/lib/repo/map";
import { type Understanding, checkUnderstanding, pickMain } from "@/lib/repo/understand";

const repo = {
  files: new Set(["shop/cli.py", "shop/api.py", "shop/core/engine.py", "shop/core/__init__.py", "shop/db/models.py", "tests/test_api.py", "samples/demo.py", "README.md"]),
  dirs: new Set(["shop", "shop/core", "shop/db", "tests", "samples"]),
  importedBy: new Map([["shop/core/engine.py", 3]]),
};
const answer = (over: Record<string, unknown> = {}) => ({
  summary: "  A   shop. ",
  actors: [{ id: "user", label: "Shopper", kind: "person", description: "Buys things." }],
  modules: [
    { id: "cli", label: "CLI", layer: "entry", main: "shop/cli.py", paths: ["./shop/cli.py"], description: "Commands." },
    { id: "core", label: "Core", layer: "core", main: "nope.py", paths: ["shop/core/"], description: "Logic." },
    { id: "db", label: "Models", layer: "data", main: null, paths: ["shop/db", "shop/missing.py"], description: "Tables." },
    { id: "tests", label: "Tests", layer: "core", main: null, paths: ["tests/"], description: "Tests." },
    { id: "demo", label: "Demo", layer: "core", main: null, paths: ["samples/demo.py"], description: "Demo." },
    { id: "fake", label: "Fake", layer: "core", main: null, paths: ["invented/"], description: "Not real." },
  ],
  externals: [{ id: "pg", label: "Postgres", description: "Data." }],
  howItWorks: [{ heading: "Flow", bullets: ["The CLI calls the core."] }],
  flows: [
    { title: "Buy", steps: [{ part: "user", file: null, action: "Runs it." }, { part: "cli", file: "shop/cli.py", action: "Parses." }, { part: "core", file: "x.py", action: "Works." }, { part: "ghost", file: null, action: "?" }] },
    { title: "Too short", steps: [{ part: "cli", file: null, action: "x" }] },
  ],
  startHere: [{ path: "shop/cli.py", why: "Start." }, { path: "nope.py", why: "x" }],
  folders: [{ path: "shop/", description: "The package." }, { path: "ghost/", description: "x" }],
  files: [{ path: "shop/api.py", description: "API." }],
  stack: [{ name: "FastAPI", reason: "Serves the API." }],
  glossary: [{ term: "Cart", meaning: "Items chosen." }],
  ...over,
});

describe("pass 1: understand", () => {
  it("keeps real runtime paths only, never supporting modules, and picks a real main file", () => {
    const r = checkUnderstanding(answer(), repo);
    if (!r.ok) throw new Error(r.problems.join());
    const u = r.value;
    expect(u.summary).toBe("A shop.");
    expect(u.modules.map((m) => [m.id, m.paths, m.main, m.fileCount])).toEqual([
      ["cli", ["shop/cli.py"], "shop/cli.py", 1],
      ["core", ["shop/core/"], "shop/core/engine.py", 2],
      ["db", ["shop/db/"], "shop/db/models.py", 1],
    ]);
    expect(u.flows).toHaveLength(1);
    expect(u.flows[0].steps.map((s) => [s.part, s.file])).toEqual([
      ["user", null],
      ["cli", "shop/cli.py"],
      ["core", null],
    ]);
    expect(u.startHere.map((s) => s.path)).toEqual(["shop/cli.py"]);
    expect(u.folders.map((s) => s.path)).toEqual(["shop"]);
  });

  it("asks for a repair when too few modules are real, and rejects answers of the wrong shape", () => {
    const r = checkUnderstanding(answer({ modules: answer().modules.slice(3) }), repo);
    expect(!r.ok && r.problems.join()).toMatch(/at least 3 modules|only 0 modules/);
    const bad = checkUnderstanding({ summary: "x" }, repo);
    expect(bad.ok).toBe(false);
    expect(checkUnderstanding("<script>", repo).ok).toBe(false);
  });

  it("adds a default actor when the model gave none", () => {
    const r = checkUnderstanding(answer({ actors: [] }), repo);
    expect(r.ok && r.value.actors.map((a) => a.id)).toEqual(["user"]);
  });

  it("prefers a module's own file, then entry-like names, then the most imported file", () => {
    const files = new Set(["pkg/a.py", "pkg/zeta.py", "pkg/__main__.py", "lib/x/y.ts", "lib/x/x.ts"]);
    const importedBy = new Map([["pkg/zeta.py", 9]]);
    expect(pickMain(["pkg/a.py"], null, { files, importedBy })).toBe("pkg/a.py");
    expect(pickMain(["pkg"], "pkg/zeta.py", { files, importedBy })).toBe("pkg/zeta.py");
    expect(pickMain(["pkg"], null, { files, importedBy })).toBe("pkg/__main__.py");
    expect(pickMain(["lib/x"], null, { files, importedBy })).toBe("lib/x/x.ts");
  });
});

describe("pass 2: map", () => {
  const u = (() => {
    const r = checkUnderstanding(answer(), repo);
    if (!r.ok) throw new Error("setup");
    return r.value as Understanding;
  })();
  const imports = new Map([
    ["cli", new Map([["core", 4]])],
    ["core", new Map([["db", 6]])],
  ]);
  const map = (over: Record<string, unknown> = {}) => ({
    groups: [
      { id: "entry", label: "Entry", layer: "entry" },
      { id: "core", label: "Core", layer: "core" },
      { id: "actors", label: "Not allowed", layer: "core" },
    ],
    placements: [
      { part: "cli", group: "entry" },
      { part: "core", group: "core" },
      { part: "pg", group: "nowhere" },
    ],
    edges: [
      { from: "cli", to: "core", label: "runs the core engine on every request" },
      { from: "core", to: "cli", label: "reverse duplicate" },
      { from: "core", to: "pg", label: "stores" },
      { from: "core", to: "core", label: "self" },
      { from: "cli", to: "ghost", label: "x" },
      { from: "pg", to: "user", label: "into an actor" },
    ],
    ...over,
  });

  it("types arrows from the import graph, adds strong missed links, connects actors and places every part", () => {
    const r = buildGraph(map(), u, imports, new Set(["cli"]));
    if (!r.ok) throw new Error(r.problems.join());
    const g = r.graph;
    expect(g.groups.map((x) => [x.id, x.layer])).toEqual([
      ["actors", "actor"],
      ["entry", "entry"],
      ["core", "core"],
      ["layer-data", "data"],
      ["layer-external", "external"],
    ]);
    expect(g.parts.map((p) => [p.id, p.group, p.kind])).toEqual([
      ["user", "actors", "actor"],
      ["cli", "entry", "code"],
      ["core", "core", "code"],
      ["db", "layer-data", "code"],
      ["pg", "layer-external", "external"],
    ]);
    expect(g.edges).toEqual([
      { from: "cli", to: "core", label: "runs the core engine", primary: true, source: "code", weight: 4 },
      { from: "core", to: "pg", label: "stores", source: "inferred" },
      { from: "user", to: "cli", label: "uses", primary: true, source: "code" },
      { from: "core", to: "db", label: "uses", source: "code", weight: 6 },
    ]);
    expect(r.stats).toEqual({ codeArrows: 3, inferredArrows: 1, addedArrows: 1, droppedArrows: 4, droppedParts: 0 });
    expect(r.flows.map((f) => f.steps.map((s) => s.part))).toEqual([["user", "cli", "core"]]);
    expect(g.howItWorks).toEqual(["Flow: The CLI calls the core."]);
  });

  it("caps groups (asking for a repair) and arrows", () => {
    const groups = Array.from({ length: 7 }, (_, i) => ({ id: `g${i}`, label: "g", layer: "core" }));
    const r = buildGraph(map({ groups }), u, imports, new Set());
    expect(!r.ok && r.problems.join()).toMatch(/at most 6 groups/);
    const many = Array.from({ length: 40 }, (_, i) => ({ from: i % 2 ? "cli" : "core", to: ["db", "pg", "cli", "core"][i % 4], label: `l${i}` }));
    const r2 = buildGraph(map({ edges: many }), u, new Map(), new Set());
    expect(r2.ok && r2.graph.edges.length).toBeLessThanOrEqual(26);
  });

  it("cuts flows where a step has no arrow", () => {
    const graph = { summary: "", howItWorks: [], groups: [], parts: ["a", "b", "c"].map((id) => ({ id, label: id, group: "g", kind: "code", description: "", paths: [] })), edges: [{ from: "a", to: "b", label: "x" }] };
    const flows = checkFlows([{ title: "t", steps: ["a", "b", "c"].map((part) => ({ part, file: null, action: "x" })) }], graph);
    expect(flows[0].steps.map((s) => s.part)).toEqual(["a", "b"]);
    expect(checkFlows([{ title: "t", steps: ["b", "a", "a"].map((part) => ({ part, file: null, action: "x" })) }], graph)).toEqual([]);
    expect(checkFlows([{ title: "t", steps: ["a", "c"].map((part) => ({ part, file: null, action: "x" })) }], graph)).toEqual([]);
  });
});
