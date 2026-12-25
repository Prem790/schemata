import { describe, expect, it } from "vitest";
import type { RepoGraph } from "@/lib/repo/graph";
import { auditRuntime, reachEntries } from "@/lib/repo/runtime";

const g = (over: Partial<RepoGraph>): RepoGraph => ({ summary: "s", howItWorks: [], groups: [], parts: [], edges: [], ...over });
const part = (id: string, group: string, kind = "code", main: string | null = null, label = id) => ({ id, label, group, kind, description: "", paths: main ? [main] : [], main });

describe("reachEntries", () => {
  it("puts a skipped package entry back on the actor's path, keeping the shortcut on hover", () => {
    const graph = g({
      groups: [{ id: "a", label: "Users", kind: "actor", layer: "actor" }, { id: "entry", label: "Entry", kind: "code", layer: "entry" }, { id: "core", label: "Core", kind: "code", layer: "core" }],
      parts: [part("app", "a", "actor"), part("factory", "entry", "code", "lib/express.js", "Framework factory"), part("lifecycle", "core", "code", "lib/application.js")],
      edges: [{ from: "app", to: "lifecycle", label: "uses", source: "code" }, { from: "factory", to: "lifecycle", label: "creates app", source: "code" }],
    });
    expect(auditRuntime(graph, []).unreachable).toEqual(["factory"]);
    const out = reachEntries(graph);
    expect(out.edges).toContainEqual({ from: "app", to: "factory", label: "uses", source: "code" });
    expect(out.edges.find((e) => e.from === "app" && e.to === "lifecycle")?.secondary).toBe(true);
    expect(auditRuntime(out, []).unreachable).toEqual([]);
    // The input is not changed.
    expect(graph.edges).toHaveLength(2);
  });

  it("connects a dynamically loaded adapter from its nearest reachable sibling, as an inferred arrow", () => {
    const graph = g({
      groups: [{ id: "a", label: "Users", kind: "actor", layer: "actor" }, { id: "eng", label: "Engines", kind: "code", layer: "engine" }, { id: "x", label: "Outside", kind: "external", layer: "external" }],
      parts: [
        part("user", "a", "actor"),
        part("cli", "eng", "code", "pkg/cli.py"),
        part("vision", "eng", "code", "pkg/engines/vision/base.py"),
        part("llm", "eng", "code", "pkg/engines/llm/openai.py"),
        part("openai", "x", "external"),
      ],
      edges: [{ from: "user", to: "cli", label: "runs" }, { from: "cli", to: "vision", label: "detects" }, { from: "llm", to: "openai", label: "calls" }],
    });
    const out = reachEntries(graph);
    expect(out.edges).toContainEqual({ from: "vision", to: "llm", label: "uses", source: "inferred" });
    expect(auditRuntime(out, []).unreachable).toEqual([]);
  });

  it("leaves boxes that a reachable module imports to the import recovery, and never links unrelated code", () => {
    const graph = g({
      groups: [{ id: "a", label: "Users", kind: "actor", layer: "actor" }, { id: "core", label: "Core", kind: "code", layer: "core" }, { id: "x", label: "Outside", kind: "external", layer: "external" }, { id: "other", label: "Other", kind: "code", layer: "core" }],
      parts: [part("user", "a", "actor"), part("api", "core", "code", "src/api.py"), part("adapter", "other", "code", "lib/adapter.py"), part("svc", "x", "external"), part("tool", "other", "code", "tools/x.py")],
      edges: [{ from: "user", to: "api", label: "calls" }, { from: "adapter", to: "svc", label: "calls" }],
    });
    // Imported by a reachable module: connectRuntime will draw the import, so nothing is inferred here.
    const imports = new Map([["api", new Map([["adapter", 2]])]]);
    expect(reachEntries(graph, imports).edges).toHaveLength(2);
    // Not imported, different group, no shared folder (depth < 2): stays unconnected rather than guessed.
    expect(reachEntries(graph).edges).toHaveLength(2);
  });
});
