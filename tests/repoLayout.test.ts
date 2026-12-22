// Engine v3: the diagram layout (top to bottom by layer, labels on the arrows) and the rules that keep it honest and
// readable (actors to their entry, an entry for each interface, no utility or unconnected boxes, capped arrows).
import { describe, expect, it } from "vitest";
import { diagramShapes, roundedPath } from "@/lib/repo/draw";
import { type Box, type RepoGraph, type RepoLayout, partBox } from "@/lib/repo/graph";
import { layoutGraph, layoutQuality } from "@/lib/repo/layout";
import { buildGraph } from "@/lib/repo/map";
import { RULES, callerOf, capArrows, ensureInterfaces, entryFor, isUtilityModule } from "@/lib/repo/rules";
import type { Understanding } from "@/lib/repo/understand";
import { opticsGraph } from "./fixtures/opticsGraph";
import { opticsGraphV3 } from "./fixtures/opticsGraphV3";

const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

describe("layout (engine v3)", () => {
  it("lays optics-framework out top to bottom by layer, readable, with no arrow through a box", async () => {
    const g = opticsGraph;
    const L = await layoutGraph(g);
    expect(L.v).toBe(2);
    expect(Object.keys(L.parts).sort()).toEqual(g.parts.map((p) => p.id).sort());

    const q = layoutQuality(g, L);
    expect(q.throughBoxes).toBe(0);
    expect(q.aspect).toBeLessThanOrEqual(1.6);
    expect(q.aspect).toBeGreaterThanOrEqual(0.5);
    // Fitted to a 1280 px canvas, 13 px labels stay at least 12 px.
    expect(Math.min(1, 1248 / L.width) * 13).toBeGreaterThanOrEqual(12);

    // Actors share the top row; outside services the bottom row; layers go down the page.
    const kind = (k: string) => g.parts.filter((p) => p.kind === k).map((p) => L.parts[p.id]);
    const actors = kind("actor");
    const ext = kind("external");
    expect(new Set(actors.map((b) => b.y)).size).toBe(1);
    expect(new Set(ext.map((b) => b.y)).size).toBe(1);
    const top = (group: string) => L.groups[group].y;
    expect(actors[0].y).toBeLessThan(top("entry"));
    expect(top("entry")).toBeLessThan(top("core"));
    expect(top("core")).toBeLessThan(top("engines"));
    expect(top("engines")).toBeLessThan(top("ext"));

    // Actors have no area; every other part sits inside its own area and in no other.
    expect(L.groups.actors).toBeUndefined();
    for (const p of g.parts.filter((x) => x.kind !== "actor")) {
      expect(inside(L.parts[p.id], L.groups[p.group])).toBe(true);
      for (const [id, b] of Object.entries(L.groups)) if (id !== p.group) expect(overlap(L.parts[p.id], b)).toBe(false);
    }

    // Labels sit on their arrows and cover no box and no other label.
    const labels = L.edges.flatMap((e) => (e.label ? [e.label] : []));
    expect(labels.length).toBeGreaterThanOrEqual(g.edges.length - 2);
    for (const l of labels) for (const b of Object.values(L.parts)) expect(overlap(l, b)).toBe(false);
    labels.forEach((a, i) => labels.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)));
    // Every arrow starts at its source box and ends at its target box (no arrowheads left floating).
    for (const e of L.edges) {
      const [first, last] = [e.points[0], e.points[e.points.length - 1]];
      const near = (pt: { x: number; y: number }, b: Box) => pt.x >= b.x - 1 && pt.x <= b.x + b.width + 1 && pt.y >= b.y - 1 && pt.y <= b.y + b.height + 1;
      expect(near(first, L.parts[e.from])).toBe(true);
      expect(near(last, L.parts[e.to])).toBe(true);
    }
  });

  it("keeps parts that aren't connected to the rest in their rows, so group areas never overlap", async () => {
    // Engine v3's real answer for optics-framework: "LLM models -> LLM providers" is its own little island.
    const g = opticsGraphV3;
    const L = await layoutGraph(g);
    const areas = Object.entries(L.groups);
    areas.forEach(([a, x], i) => areas.slice(i + 1).forEach(([b, y]) => expect(overlap(x, y), `${a} overlaps ${b}`).toBe(false)));
    expect(L.parts.llm.y).toBeGreaterThan(L.groups.core.y);
    expect(L.parts["llm-providers"].y).toBe(L.parts.appium.y);
    expect(layoutQuality(g, L).throughBoxes).toBe(0);
  });

  it("moves a group's title off the arrows when there's a free spot along the top", async () => {
    // With no free spot, the title goes where the fewest arrows cross and its plate is drawn over them; that may
    // happen to two areas per diagram at most.
    for (const g of [opticsGraph, opticsGraphV3]) {
      const L = await layoutGraph(g);
      const s = diagramShapes(g, L);
      let crossed = 0;
      for (const b of s.bands) {
        const t = b.title;
        const hit = L.edges.some((e) =>
          e.points.some((p, i) => {
            const q = e.points[i + 1];
            return !!q && Math.max(p.x, q.x) >= t.x && Math.min(p.x, q.x) <= t.x + t.width && Math.max(p.y, q.y) >= t.y && Math.min(p.y, q.y) <= t.y + t.height;
          }),
        );
        if (hit) crossed++;
      }
      expect(crossed).toBeLessThanOrEqual(2);
    }
  });

  it("puts each arrow label on the colour of the area it sits on", async () => {
    const s = diagramShapes(opticsGraphV3, await layoutGraph(opticsGraphV3));
    const inCore = s.edges.find((e) => e.from === "runner" && e.to === "session")?.label;
    expect(inCore?.on).toBe("core");
  });

  it("draws the same shapes for every renderer, and still reads older layouts (parts relative to their group)", async () => {
    const s = diagramShapes(opticsGraph, await layoutGraph(opticsGraph));
    expect(s.nodes.filter((n) => n.shape === "actor")).toHaveLength(4);
    expect(s.nodes.find((n) => n.id === "cli")?.sub).toBe("cli.py");
    expect(s.edges.find((e) => e.from === "drivers" && e.to === "appium")?.dashed).toBe(true);
    expect(s.bands.map((b) => b.id)).not.toContain("actors");

    const old: RepoLayout = { width: 300, height: 100, groups: { core: { x: 100, y: 10, width: 200, height: 80 } }, parts: { a: { x: 20, y: 30, width: 150, height: 40 } }, edges: [] };
    expect(partBox(old, { id: "a", group: "core" })).toEqual({ x: 120, y: 40, width: 150, height: 40 });
  });

  it("rounds the corners of a route", () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 0, y: 50 }, { x: 40, y: 50 }])).toBe("M0,0 L0,42 Q0,50 8,50 L40,50");
  });
});

const mod = (id: string, label: string, layer: Understanding["modules"][number]["layer"], main: string | null, description = label) => ({
  id,
  label,
  layer,
  main,
  paths: main ? [main] : [],
  description,
  fileCount: 1,
});
const understanding = (over: Partial<Understanding> = {}): Understanding => ({
  summary: "A test automation engine with a CLI, an HTTP API and an MCP server.",
  actors: [
    { id: "cli-user", label: "CLI user", kind: "person", description: "Runs suites." },
    { id: "api-client", label: "API client", kind: "program", description: "Calls the HTTP API." },
    { id: "mcp-client", label: "MCP client", kind: "program", description: "An AI agent." },
    { id: "caller", label: "Python caller", kind: "program", description: "Imports the library." },
  ],
  modules: [
    mod("cli", "CLI", "entry", "app/helper/cli.py"),
    mod("api", "API server", "entry", "app/api_server.py"),
    mod("kw", "Keyword API", "core", "app/api/keywords.py"),
    mod("session", "Session core", "core", "app/common/session.py"),
    mod("drivers", "Driver engine", "engine", "app/engines/drivers/appium_driver.py", "Appium and Selenium drivers."),
  ],
  externals: [
    { id: "appium", label: "Appium server", description: "Mobile automation server." },
    { id: "stripe", label: "Stripe API", description: "Payments." },
  ],
  howItWorks: [],
  flows: [],
  startHere: [],
  folders: [],
  files: [],
  stack: [],
  glossary: [],
  ...over,
});

describe("engine v3 rules", () => {
  it("never makes a box of a utility folder alone", () => {
    expect(isUtilityModule(["app/common/"])).toBe(true);
    expect(isUtilityModule(["app/utils.py", "app/helpers/"])).toBe(true);
    expect(isUtilityModule(["app/common/runner/"])).toBe(false);
    expect(isUtilityModule(["app/common/", "app/session.py"])).toBe(false);
  });

  it("points each actor at the entry for how it uses the project", () => {
    const u = ensureInterfaces(understanding(), ["app/mcp_server.py", "app/api_server.py", "app/helper/cli.py", "tests/test_mcp.py"], { entryPoints: [], routes: [] }, 20);
    expect(u.modules.find((m) => m.id === "mcp-server")).toMatchObject({ label: "MCP server", layer: "entry", main: "app/mcp_server.py" });
    const to = (id: string) => entryFor(u.actors.find((a) => a.id === id)!, u.modules);
    expect([to("cli-user"), to("api-client"), to("mcp-client"), to("caller")]).toEqual(["cli", "api", "mcp-server", "kw"]);
  });

  it("adds an interface's entry only from a real runtime file", () => {
    const u = ensureInterfaces(understanding(), ["tests/test_mcp.py", "docs/mcp.md"], { entryPoints: [], routes: [] }, 20);
    expect(u.modules.some((m) => /mcp/i.test(m.label))).toBe(false);
  });

  it("finds the module that calls an outside service by name", () => {
    expect(callerOf({ label: "Appium server", description: "" }, understanding().modules.map((m) => ({ ...m })))).toBe("drivers");
    expect(callerOf({ label: "Stripe API", description: "" }, understanding().modules.map((m) => ({ ...m })))).toBeNull();
  });

  it("keeps at most 5 arrows per box and shows its 3 strongest; every box keeps one shown arrow", () => {
    const e = (to: string, source: "code" | "inferred", weight?: number) => ({ from: "a", to, label: "x", source, weight });
    const out = capArrows([e("b", "inferred"), e("c", "code", 9), e("d", "code", 2), e("f", "inferred"), e("g", "inferred"), e("h", "code", 5), e("i", "inferred")], new Set());
    expect(out.edges).toHaveLength(RULES.maxOut);
    expect(out.dropped).toBe(2);
    // The weakest (inferred, last) are dropped; the 3 strongest are shown...
    expect(out.edges.map((x) => x.to).sort()).toEqual(["b", "c", "d", "f", "h"]);
    for (const id of ["c", "d", "h"]) expect(out.edges.find((x) => x.to === id)?.secondary).toBeUndefined();
    // ...and b and f too: a box whose only arrow would be hidden still shows it.
    for (const id of ["b", "f"]) expect(out.edges.find((x) => x.to === id)?.secondary).toBeUndefined();
    // A hidden arrow, when its box has another one shown.
    const more = capArrows([...out.edges, { from: "z", to: "c", label: "x", source: "code", weight: 1 }, { from: "z", to: "d", label: "x" }, { from: "z", to: "h", label: "x" }, { from: "z", to: "b", label: "x" }], new Set());
    expect(more.edges.find((x) => x.from === "z" && x.to === "b")?.secondary).toBe(true);
  });

  it("builds the diagram: actors to their entry, outside services connected or dropped, no orphans", () => {
    const u = ensureInterfaces(understanding(), ["app/mcp_server.py"], { entryPoints: [], routes: [] }, 20);
    const imports = new Map([
      ["cli", new Map([["kw", 4]])],
      ["api", new Map([["kw", 3]])],
      ["mcp-server", new Map([["kw", 2]])],
      ["kw", new Map([["session", 5]])],
      ["session", new Map([["drivers", 3]])],
    ]);
    const raw = {
      groups: [
        { id: "entry", label: "Entry", layer: "entry" },
        { id: "core", label: "Core", layer: "core" },
        { id: "eng", label: "Engines", layer: "engine" },
        { id: "ext", label: "Outside", layer: "external" },
      ],
      placements: [],
      // The model sends every actor to the CLI, as engine v2's answer for optics-framework did.
      edges: ["cli-user", "api-client", "mcp-client", "caller"].map((a) => ({ from: a, to: "cli", label: "uses" })),
    };
    const r = buildGraph(raw, u, imports, new Set(["cli"]));
    if (!r.ok) throw new Error(r.problems.join());
    const g = r.graph as RepoGraph;
    const actorEdges = g.edges.filter((e) => e.from.endsWith("client") || e.from === "cli-user" || e.from === "caller").map((e) => `${e.from}>${e.to}`);
    expect(actorEdges.sort()).toEqual(["api-client>api", "caller>kw", "cli-user>cli", "mcp-client>mcp-server"]);
    expect(g.edges).toContainEqual(expect.objectContaining({ from: "drivers", to: "appium", source: "inferred" }));
    expect(g.parts.some((p) => p.id === "stripe")).toBe(false);
    expect(r.stats.droppedParts).toBe(1);
    for (const p of g.parts) expect(g.edges.some((e) => e.from === p.id || e.to === p.id)).toBe(true);
  });
});
