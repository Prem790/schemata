import { describe, expect, it } from "vitest";
import { diagramShapes } from "@/lib/repo/draw";
import { diagramSvgBody, hexColours, repoMermaid, repoSvg } from "@/lib/repo/export";
import { ICON_PATHS, actorIcon, fileBadge } from "@/lib/repo/icons";
import { boxSize, layoutGraph } from "@/lib/repo/layout";
import type { RepoGraph, RepoLayout } from "@/lib/repo/graph";

const graph: RepoGraph = {
  summary: "s",
  howItWorks: ["h"],
  groups: [
    { id: "web", label: "Web <app>", kind: "frontend" },
    { id: "ext", label: "Outside", kind: "external" },
  ],
  parts: [
    { id: "ui", label: 'UI "pages" & <script>', group: "web", kind: "ui", description: "d", paths: ["web/"], main: "web/index.tsx", fileCount: 12 },
    { id: "db", label: "Postgres", group: "ext", kind: "external", description: "d", paths: [] },
  ],
  edges: [{ from: "ui", to: "db", label: "reads" }],
};
const layout: RepoLayout = {
  width: 400,
  height: 120,
  groups: { web: { x: 0, y: 0, width: 190, height: 110 }, ext: { x: 220, y: 0, width: 180, height: 110 } },
  parts: { ui: { x: 18, y: 40, width: 200, height: 56 }, db: { x: 18, y: 40, width: 150, height: 56 } },
  edges: [{ from: "ui", to: "db", points: [{ x: 168, y: 68 }, { x: 238, y: 68 }] }],
};

describe("repository diagram exports", () => {
  it("makes a standalone SVG with every label escaped", () => {
    const svg = repoSvg(graph, layout, "acme/<shop>");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("acme/&lt;shop&gt;");
    expect(svg).toContain("Web &lt;app&gt;");
    expect(svg).toContain("UI &quot;pages&quot; &amp; &lt;");
    expect(svg).not.toContain("<script>");
    expect(svg.match(/<path [^>]*marker-end/g)).toHaveLength(1);
    expect(svg).toContain('width="456"');
  });

  it("puts a kind icon on every box and a file-count badge on parts with files", () => {
    const s = diagramShapes(graph, layout);
    expect(s.nodes.map((n) => [n.id, n.icon, n.badge?.text ?? null])).toEqual([
      ["ui", "entry", "12"],
      ["db", "external", null],
    ]);
    const svg = repoSvg({ ...graph, parts: graph.parts.map((p) => (p.id === "ui" ? { ...p, label: "UI" } : p)) }, { ...layout, parts: { ...layout.parts, ui: { x: 18, y: 40, width: 200, height: 58 } } }, "x");
    expect(svg).toContain(ICON_PATHS.entry);
    expect(svg).toContain(ICON_PATHS.external);
    expect(svg).toContain(">12</text>");
    expect(svg).toContain("<title>12 files</title>");
  });

  it("names actor icons by kind, guessing for older analyses, and sizes boxes for the icon and the badge", () => {
    expect(actorIcon("Tester")).toBe("person");
    expect(actorIcon("API client")).toBe("program");
    expect(actorIcon("MCP client")).toBe("program");
    expect(actorIcon("Payment webhook service")).toBe("service");
    expect(actorIcon("Anyone", "service")).toBe("service");
    expect([fileBadge(1), fileBadge(12), fileBadge(1234)]).toEqual([
      { text: "1", title: "1 file" },
      { text: "12", title: "12 files" },
      { text: "1.2k", title: "1,234 files" },
    ]);
    const plain = boxSize({ kind: "code", label: "Runner", main: "a/session_manager.py", paths: [] });
    const badged = boxSize({ kind: "code", label: "Runner", main: "a/session_manager.py", paths: [], fileCount: 120 });
    expect(badged.width).toBeGreaterThan(plain.width);
    expect(boxSize({ kind: "code", label: "x".repeat(80), main: null, paths: [] }).width).toBe(250);
  });

  it("makes a Mermaid flowchart with areas, quoted labels and labelled arrows", () => {
    const m = repoMermaid(graph);
    expect(m.split("\n")[0]).toBe("flowchart TD");
    expect(m).toContain('subgraph n_g_web["Web app"]');
    expect(m).toContain('n_ui["UI #quot;pages#quot; & script"]');
    expect(m).toContain('n_db[("Postgres")]');
    expect(m).toContain('n_ui -->|"reads"| n_db');
  });

  it("draws the link-preview schematic without any text", () => {
    const body = diagramSvgBody(diagramShapes(graph, layout), hexColours("dark"), { idPrefix: "p", schematic: true });
    expect(body).not.toContain("<text");
    // One arrow with its head as a plain shape: markers, like blurred shadows, are very slow in that renderer.
    expect(body).not.toMatch(/marker-end|filter=/);
    expect(body.match(/<path d="M[^"]* L[^"]* L[^"]* z"/g)).toHaveLength(1);
    // Two areas, and two boxes with their shadows; no label or title plates.
    expect(body.match(/<rect /g)).toHaveLength(6);
  });
});

describe("the map by layer", () => {
  it("splits the drawing without losing or repeating anything", async () => {
    const layout = await layoutGraph(graph);
    const shapes = diagramShapes(graph, layout);
    const [areas, lines, boxes] = (["areas", "lines", "boxes"] as const).map((only) => diagramSvgBody(shapes, hexColours(), { only }));
    expect(areas.match(/<rect/g)).toHaveLength(shapes.bands.length);
    expect(areas + boxes).not.toContain("<path d=\"M" + shapes.edges[0].d.slice(1));
    expect(lines).toContain(shapes.edges[0].d);
    for (const n of shapes.nodes) expect(boxes).toContain(`x="${n.x}" y="${n.y}"`);
    // Filters would be redrawn on every frame of a moving map.
    expect(areas + lines.replace(/<defs>.*<\/defs>/, "") + boxes).not.toContain("filter=");
  });
  it("leaves the title row out when there is no title", async () => {
    const layout = await layoutGraph(graph);
    const height = (title: string) => Number(repoSvg(graph, layout, title).match(/height="(\d+)"/)![1]);
    expect(height("a/b") - height("")).toBe(44);
  });
});
