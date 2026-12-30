// The repository panel's text: step evidence, the parts an answer cites, the file tree and the Markdown export.
import { describe, expect, it } from "vitest";
import { arrowSentence } from "@/lib/repo/display";
import { labelLines, textWidth } from "@/lib/repo/layoutText";
import { type Flow, stepText, byLayer, citedParts, fileRows, guideMarkdown, readable, stepEvidence } from "@/lib/repo/guide";
import type { RepoGraph } from "@/lib/repo/graph";
import { frame, openingViewport, viewportFor } from "@/lib/repo/viewport";

const part = (id: string, label: string, paths: string[], main?: string) => ({ id, label, kind: "code", group: "g", description: `${label} text`, paths, main });
const graph = {
  summary: "A test repository.",
  howItWorks: [],
  groups: [{ id: "g", label: "Core", kind: "backend", layer: "core" }],
  parts: [part("cli", "Command line", ["src/cli.py"], "src/cli.py"), part("job_runner", "Runner", ["src/run/"]), part("drivers", "Drivers", ["src/run/drivers/"])],
  edges: [
    { from: "cli", to: "job_runner", label: "starts", source: "code" },
    { from: "drivers", to: "job_runner", label: "reports", source: "inferred" },
  ],
} as unknown as RepoGraph;
const flow: Flow = { title: "Run", steps: ["cli", "job_runner", "drivers", "cli"].map((p) => ({ part: p, action: `Uses ${p}`, file: null })) };

describe("repository panel", () => {
  it("says for each step whether its arrow was read from the code", () => {
    expect(flow.steps.map((_, i) => stepEvidence(graph, flow, i))).toEqual([
      "Where it starts",
      "Seen in the code",
      "Inferred, not seen in the code",
      "No evidence recorded",
    ]);
  });

  it("finds the parts an answer cites, by file and then by the closest folder", () => {
    expect(citedParts(graph, ["src/cli.py", "src/run/drivers/web.py", "src/run/loop.py", "README.md"])).toEqual(["cli", "drivers", "job_runner"]);
  });

  it("shows a part's name where the text has its id", () => {
    expect(readable(graph, "The job_runner calls `job_runner`.")).toBe("The Runner calls `job_runner`.");
  });

  it("does not say a part's name twice when the arrow's label already names it", () => {
    expect(arrowSentence("Public interface", "re-exports API", "Public API")).toBe("Public interface → Public API: re-exports API.");
    expect(arrowSentence("Public API", "creates sessions", "Session orchestration")).toBe("Public API → Session orchestration: creates sessions.");
    expect(arrowSentence("Session orchestration", "calls", "Transport adapter")).toBe("Session orchestration calls Transport adapter.");
    // A small word in both is not a repeat.
    expect(arrowSentence("Router", "hands to", "Path to handler")).toBe("Router hands to Path to handler.");
  });

  it("rewords the sentences older maps stored, and leaves written ones alone", () => {
    const old: Flow = { title: "Run", steps: [{ part: "cli", action: "Starts.", file: null }, { part: "job_runner", action: "Command line runs Runner.", file: null }] };
    const g = { ...graph, edges: [{ from: "cli", to: "job_runner", label: "runs", source: "code" }] } as RepoGraph;
    expect(stepText(g, old, 1)).toBe("Command line runs Runner.");
    const named = { ...g, edges: [{ ...g.edges[0], label: "starts runners" }] };
    expect(stepText(named, { ...old, steps: [old.steps[0], { ...old.steps[1], action: "Command line starts runners Runner." }] }, 1)).toBe("Command line → Runner: starts runners.");
    expect(stepText(named, { ...old, steps: [old.steps[0], { ...old.steps[1], action: "Hands over each job." }] }, 1)).toBe("Hands over each job.");
  });

  it("lists the groups in the order the map draws them", () => {
    const groups = [{ id: "x", label: "X", kind: "external", layer: "external" }, ...graph.groups, { id: "u", label: "U", kind: "other", layer: "actor" }] as RepoGraph["groups"];
    expect(byLayer(groups).map((g) => g.id)).toEqual(["u", "g", "x"]);
  });

  it("lists every path once, with the folders above it", () => {
    expect(fileRows(graph, null).map((r) => r.path)).toEqual(["src/", "src/cli.py", "src/run/", "src/run/drivers/"]);
    expect(guideMarkdown({ owner: "o", name: "n", graph, notes: null, url: "https://x/o/n" })).toContain("- Runner — Runner text");
  });
});

describe("map views", () => {
  it("gives a long name a second line instead of cutting it", () => {
    expect(labelLines("Runner", 180)).toEqual(["Runner"]);
    expect(labelLines("Compatibility and support tools", 190).join(" ")).toBe("Compatibility and support tools");
    const long = labelLines("An extremely long component name that nobody could ever fit in two short lines", 120);
    expect(long).toHaveLength(2);
    expect(long[1].endsWith("…")).toBe(true);
    for (const line of long) expect(textWidth(line, 12)).toBeLessThanOrEqual(120);
  });
  it("opens a normal map whole on a desktop, inside the map area", () => {
    const v = openingViewport(1295, 980, 914, 624);
    expect(v.zoom * 914 + v.y).toBeLessThanOrEqual(624 - frame.bottom + 1);
    expect(v.zoom * 1295).toBeLessThanOrEqual(980);
  });
  it("brings the parts it is asked for to the middle of the free space", () => {
    const v = viewportFor([{ x: 1000, y: 800, width: 160, height: 44 }], 980, 680, 380);
    expect((1000 + 80) * v.zoom + v.x).toBeCloseTo(300);
    expect(v.zoom).toBeLessThanOrEqual(1.15);
  });
});
