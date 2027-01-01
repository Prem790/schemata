// Labels, arrows and area titles on real saved maps: nothing covers a name, and nothing leaves the map.
import { describe, expect, it } from "vitest";
import { diagramShapes } from "@/lib/repo/draw";
import type { Box, RepoGraph, RepoLayout } from "@/lib/repo/graph";
import { clearTitles, layoutGraph, layoutQuality } from "@/lib/repo/layout";
import { pieces, placeLabels, placeTitle } from "@/lib/repo/layoutGeometry";
import { refineModules } from "@/lib/repo/refine";
import { SIGNAL_ROLES, describeRoles, plainDescription } from "@/lib/repo/signals";
import { UNDERSTAND_SYSTEM, type Understanding, fitSummary } from "@/lib/repo/understand";
import savedMaps from "./fixtures/savedMaps.json";

const touch = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/** Crossings of the arrows always shown, as these maps were saved before labels and titles were placed this way. */
const CROSSINGS: Record<string, number> = { fastapi: 9, express: 0, flask: 6, ripgrep: 1, gin: 4, requests: 2 };
const maps = savedMaps as unknown as { name: string; graph: RepoGraph }[];

describe("saved maps, laid out again", () => {
  it("keep labels off boxes, titles and each other, and add no crossing", { timeout: 60_000 }, async () => {
    const total = { onArrow: 0, throughTitle: 0, missing: 0 };
    for (const { name, graph } of maps) {
      const layout = await layoutGraph(graph);
      const s = diagramShapes(graph, layout);
      expect(layoutQuality(graph, layout).crossings, name).toBeLessThanOrEqual(CROSSINGS[name]);
      expect(layoutQuality(graph, layout, true).throughBoxes, name).toBe(0);
      const shown = s.edges.filter((e) => !e.secondary);
      const route = (index: number) => pieces(layout.edges[index].points);
      for (const e of shown) {
        if (!e.label) {
          total.missing++;
          continue;
        }
        for (const n of s.nodes) expect(touch(e.label, n), `${name}: "${e.label.text}" on ${n.label}`).toBe(false);
        for (const b of s.bands) expect(touch(e.label, b.title), `${name}: "${e.label.text}" on ${b.label}`).toBe(false);
        for (const o of shown) {
          if (o.index <= e.index) continue;
          if (o.label) expect(touch(e.label, o.label), `${name}: "${e.label.text}" on "${o.label.text}"`).toBe(false);
        }
        total.onArrow += shown.filter((o) => o !== e && route(o.index).some((p) => touch(e.label!, p))).length;
      }
      total.throughTitle += s.bands.reduce((n, b) => n + shown.filter((e) => route(e.index).some((p) => touch(b.title, p))).length, 0);
      // Every area, arrow and label is inside the map.
      const all: Box[] = [...s.bands, ...s.nodes, ...s.edges.flatMap((e) => (e.label ? [e.label] : [])), ...s.edges.flatMap((e) => route(e.index))];
      for (const b of all) {
        expect(Math.min(b.x, b.y), name).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, name).toBeLessThanOrEqual(layout.width);
        expect(b.y + b.height, name).toBeLessThanOrEqual(layout.height);
      }
    }
    // These six maps were saved with 28 labels on other arrows and 19 arrows through titles.
    expect(total.onArrow).toBeLessThanOrEqual(1);
    expect(total.throughTitle).toBeLessThanOrEqual(4);
    expect(total.missing).toBeLessThanOrEqual(1);
  });
});

describe("one arrow's label", () => {
  const down = (x: number) => ({ text: "", secondary: false, points: [{ x, y: 0 }, { x, y: 200 }] });
  it("slides sideways, still on its own arrow, when another runs close by", () => {
    const [label] = placeLabels([{ ...down(100), text: "opens connection" }, down(130)], []);
    expect(touch(label!, { x: 130, y: 0, width: 0, height: 200 })).toBe(false);
    expect(label!.x).toBeLessThanOrEqual(100);
    expect(label!.x + label!.width).toBeGreaterThanOrEqual(100);
  });
  it("is left out, not drawn over a box or past the edge, when there is no clear spot", () => {
    const part = (id: string) => ({ id, label: id, group: "g", kind: "code", description: "", paths: [] });
    const graph: RepoGraph = {
      summary: "",
      howItWorks: [],
      groups: [{ id: "g", label: "G", kind: "backend", layer: "core" }],
      parts: [part("a"), part("b")],
      edges: [{ from: "a", to: "b", label: "opens connection" }],
    };
    const base = { v: 2 as const, width: 120, height: 200, groups: {}, parts: { a: { x: 8, y: 8, width: 100, height: 50 }, b: { x: 8, y: 80, width: 100, height: 50 } } };
    const points = [{ x: 20, y: 58 }, { x: 20, y: 80 }];
    const labelled = (label?: null) => diagramShapes(graph, { ...base, edges: [{ from: "a", to: "b", points, label }] } as RepoLayout).edges[0].label;
    expect(labelled(null)).toBeNull();
    // Layouts from before labels had a place of their own still show one, inside the map.
    const old = labelled()!;
    expect(old.x).toBeGreaterThanOrEqual(0);
    expect(old.x + old.width).toBeLessThanOrEqual(120);
  });
});

describe("an area's title", () => {
  const graph = {
    summary: "",
    howItWorks: [],
    groups: [{ id: "g", label: "Public request entry", kind: "api", layer: "entry" }],
    parts: ["a", "b"].map((id) => ({ id, label: id, group: id === "a" ? "actors" : "g", kind: "code", description: "", paths: [] })),
    edges: [{ from: "a", to: "b", label: "" }],
  } as RepoGraph;
  const layout: RepoLayout = {
    v: 2,
    width: 200,
    height: 260,
    groups: { g: { x: 10, y: 100, width: 172, height: 100 } },
    parts: { a: { x: 40, y: 10, width: 110, height: 36 }, b: { x: 28, y: 132, width: 136, height: 52 } },
    edges: [{ from: "a", to: "b", points: [{ x: 96, y: 46 }, { x: 96, y: 132 }], label: null }],
  };
  const crossed = (l: RepoLayout) => placeTitle(graph.groups[0].label, l.groups.g, l.edges, []).crossed;
  it("gets room beside the arrow, and nothing else moves", () => {
    expect(crossed(layout)).toBe(1);
    const cleared = clearTitles(graph, layout);
    expect(crossed(cleared)).toBe(0);
    const dx = cleared.parts.b.x - layout.parts.b.x;
    expect(cleared.edges[0].points).toEqual(layout.edges[0].points.map((p) => ({ x: p.x + dx, y: p.y })));
    expect(cleared.groups.g.x).toBeGreaterThanOrEqual(0);
    expect(cleared.groups.g.x + cleared.groups.g.width).toBeLessThanOrEqual(cleared.width);
  });
  it("keeps its area's size when the areas beside it leave no room", () => {
    const walled = { ...layout, groups: { ...layout.groups, left: { x: -200, y: 100, width: 204, height: 100 }, right: { x: 188, y: 100, width: 200, height: 100 } } };
    expect(clearTitles(graph, walled).groups.g.width).toBe(172);
  });
});

describe("text on the page", () => {
  it("asks for an overview of 6 or 7 lines and keeps whole sentences", () => {
    expect(UNDERSTAND_SYSTEM).toMatch(/summary: 2 or 3 sentences, 40 to 48 words/);
    const one = "Koa is a small web framework for Node.js that people use to build APIs. ".trim();
    const long = "It passes each request through a list of middleware functions and collects what they return into one reply for the client.";
    expect(fitSummary(`${one} ${long}`)).toBe(`${one} ${long}`);
    expect(fitSummary(`${one} ${long} ${long} ${long}`)).toBe(`${one} ${long} ${long}`);
  });
  it("describes a part found in the code in words, never by quoting the code", () => {
    const u = { modules: [], actors: [], externals: [] } as unknown as Understanding;
    const { modules } = refineModules(u, [{ file: "src/blueprints.py", line: 3, role: "Routing", call: "Blueprint(", remote: false }], 5, true);
    expect(modules[0].description).toBe("This part matches each request to the code that handles it.");
    // Every role has words of its own, not the fallback.
    for (const role of SIGNAL_ROLES) expect(describeRoles([role]), role).not.toBe(`This part handles ${role.toLowerCase()}.`);
  });
  it("rewords descriptions saved before, and leaves the others alone", () => {
    expect(plainDescription("HTTP server: found at gin.Default( in doc.go.")).toBe("This part starts the web server and listens for requests.");
    expect(plainDescription("Middleware & ASGI: found at class _Limit in fastapi/_body_limit.py.")).toMatch(/^This part runs shared steps .* and answers requests .*\.$/);
    expect(plainDescription("Reads settings: from a file.")).toBe("Reads settings: from a file.");
  });
});
