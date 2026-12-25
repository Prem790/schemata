import { collectSignals } from "@/lib/repo/signals";
import { expect, it } from "vitest";
import { ENGINE_VERSION, REPO_JOB_KIND } from "@/lib/repo/engine";
import type { RepoGraph, RepoLayout } from "@/lib/repo/graph";
import { refineRoutes, layoutQuality, simplifyCandidate } from "@/lib/repo/layout";
import { checkFlows } from "@/lib/repo/map";
import { refineModules, pruneOverview } from "@/lib/repo/refine";
import { auditRuntime, connectRuntime, runtimeFlows } from "@/lib/repo/runtime";
import type { Understanding } from "@/lib/repo/understand";
import { opticsGraphV3 } from "./fixtures/opticsGraphV3";

function graph(n = 5): RepoGraph {
  const parts = Array.from({ length: n }, (_, i) => ({
    id: String(i),
    kind: i ? "code" : "actor",
    group: "g",
    description: "",
    label: "Part " + i,
    paths: [],
  }));
  return {
    summary: "",
    howItWorks: [],
    parts,
    groups: [{ id: "g", label: "Main", kind: "library" }],
    edges: parts.slice(1).map((p, i) => ({
      from: String(i),
      to: p.id,
      label: "dispatches",
      source: "code",
    })),
  };
}
it("isolates v8 queue claims", () => {
  expect(ENGINE_VERSION).toBe(8);
  expect(REPO_JOB_KIND).toBe("repo_analysis_v8");
});
it("recovers an actor path from surviving arrows when the proposed flow breaks", () => {
  const g = graph();
  g.parts[1].kind = "external";
  g.parts[1].boundary = "environment";
  g.edges.push({ from: "3", to: "2", label: "returns" });
  const short = checkFlows(
    [
      {
        title: "broken",
        steps: ["0", "1", "4"].map((part) => ({
          part,
          file: null,
          action: "next",
        })),
      },
    ],
    g,
  );
  const flows = runtimeFlows(g, short);
  expect(flows[0].steps.map((s) => s.part)).toEqual(["0", "1", "2", "3", "4"]);
  expect(checkFlows(flows, g)).toEqual(flows);
  expect(runtimeFlows({ ...g, edges: [] }, [])).toEqual([]);
  const real = runtimeFlows(opticsGraphV3, []);
  expect(real[0].steps.length).toBeGreaterThanOrEqual(3);
  expect(checkFlows(real, opticsGraphV3)).toEqual(real);
});
it("restores the strongest import then traverses its downstream links, retaining unsupported code", () => {
  const g = graph(6);
  g.edges.splice(2, 1);
  g.edges.pop();
  g.edges.push({
    from: "1",
    to: "5",
    label: "likely",
    source: "inferred",
    secondary: true,
  });
  const result = connectRuntime(
    g,
    new Map([
      ["1", new Map([["3", 1]])],
      ["2", new Map([["3", 5]])],
    ]),
  );
  expect(result.edges).toContainEqual(
    expect.objectContaining({ from: "2", to: "3", weight: 5 }),
  );
  expect(auditRuntime(result, [])).toMatchObject({
    unreachableParts: 1,
    unreachable: ["5"],
  });
  expect(result.parts[5]).toMatchObject({
    secondary: true,
    group: result.groups.find((x) => x.label === "Supporting")!.id,
  });
});
it("retains role and remote modules after pass one even under a directory owner", () => {
  const u = {
    modules: [
      {
        id: "app",
        label: "App",
        main: "src/main.py",
        paths: ["src/"],
        layer: "core",
        description: "",
        fileCount: 3,
      },
    ],
    actors: [],
    externals: [],
  } as unknown as Understanding;
  const signals = ["main", "adapter", "session"].map((name, i) => ({
    file: "src/" + name + ".py",
    role: ["HTTP API", "Remote call", "Session management"][i],
    line: 1,
    call: "call",
    remote: i === 1,
  }));
  const result = refineModules(u, signals, 20, true);
  expect(result.modules.map((m) => m.main).sort()).toEqual(
    signals.map((s) => s.file).sort(),
  );
  const g = graph();
  g.parts.push({
    ...g.parts[1],
    id: "adapter",
    main: signals[1].file,
    label: "Helpers",
  });
  expect(
    pruneOverview(
      g,
      { kind: "library", operation: "load", style: "web" },
      signals,
    ).graph.parts,
  ).toContain(g.parts.at(-1));
});
it("demotes weak inferred links before proven ones, retaining the entire directed backbone", () => {
  const g = graph(26);
  g.edges.push(
    { from: "1", to: "5", source: "code", weight: 1, label: "reads" },
    { from: "1", to: "6", source: "inferred", weight: 3, label: "uses" },
    { from: "1", to: "7", source: "inferred", weight: 2, label: "uses" },
  );
  const l = {
    parts: {},
    edges: g.edges.map((e) => ({ ...e, points: [] })),
  } as unknown as RepoLayout;
  const view = simplifyCandidate(g, l);
  expect(view.edges.filter((e) => e.secondary).map((e) => e.to)).toEqual([
    "6",
    "7",
  ]);
  expect(auditRuntime(view, []).unreachableParts).toBe(0);
  expect(g.edges.every((e) => !e.secondary)).toBe(true);
});
it("reduces excess visible crossings without discarding inspectable geometry", () => {
  const g = graph(15);
  g.edges.push({ from: "0", to: "14", label: "shortcut", source: "inferred" });
  const l = {
    width: 30,
    height: 30,
    parts: {},
    groups: {},
    edges: g.edges.map((e, i) => ({
      from: e.from,
      to: e.to,
      points:
        i === 14
          ? [
              { x: 0, y: 2 },
              { x: 20, y: 2 },
            ]
          : [
              { x: i + 1, y: 0 },
              { x: i + 1, y: 4 },
            ],
    })),
  } satisfies RepoLayout;
  const view = simplifyCandidate(g, l);
  expect(layoutQuality(view, l).crossings).toBe(0);
  expect(layoutQuality(view, l, true).crossings).toBe(14);
});

it("recognises package exports but ignores calls in documentation tests", () => {
  const files = new Map(
    ["pkg/__init__.py", "pkg/client.py", "doctests/client.py"].map((path) => [
      path,
      {
        path,
        text: path.startsWith("doctests")
          ? "requests.post(url)"
          : "from .api import request",
        size: 30,
      },
    ]),
  );
  expect(
    collectSignals({ files }, files.keys()).map((x) => [x.file, x.role]),
  ).toEqual([["pkg/__init__.py", "Public interface"]]);
});

it("improves hover routing without changing visible links or hiding further arrows",()=>{
 const g=graph(3);
 g.edges[1].secondary=true;
 const parts=Object.fromEntries(g.parts.map((p,i)=>[p.id,{x:i*20,y:30,width:5,height:5}]));
 const layout=(x:number):RepoLayout=>({
   width:60,height:40,parts,groups:{},
   edges:[{from:"0",to:"1",points:[{x:0,y:5},{x:10,y:5}]},
   {from:"1",to:"2",points:[{x,y:0},{x,y:10}]}]
 });
 const old=layout(5), improvement=layout(15);
 expect(refineRoutes(g,old,[{...improvement,width:300},improvement])).toBe(improvement);
 expect(refineRoutes(g,improvement,[old])).toBe(improvement);
 expect(g.edges.map(e=>!!e.secondary)).toEqual([false,true]);
});
