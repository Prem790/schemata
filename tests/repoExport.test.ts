import { describe, expect, it } from "vitest";
import { repoMermaid, repoSvg } from "@/lib/repo/export";
import type { RepoGraph, RepoLayout } from "@/lib/repo/graph";

const graph: RepoGraph = {
  summary: "s",
  howItWorks: ["h"],
  groups: [
    { id: "web", label: "Web <app>", kind: "frontend" },
    { id: "ext", label: "Outside", kind: "external" },
  ],
  parts: [
    { id: "ui", label: 'UI "pages" & <script>', group: "web", kind: "ui", description: "d", paths: ["web/"] },
    { id: "db", label: "Postgres", group: "ext", kind: "external", description: "d", paths: [] },
  ],
  edges: [{ from: "ui", to: "db", label: "reads" }],
};
const layout: RepoLayout = {
  width: 400,
  height: 120,
  groups: { web: { x: 0, y: 0, width: 190, height: 110 }, ext: { x: 220, y: 0, width: 180, height: 110 } },
  parts: { ui: { x: 18, y: 40, width: 150, height: 56 }, db: { x: 18, y: 40, width: 150, height: 56 } },
  edges: [{ from: "ui", to: "db", points: [{ x: 168, y: 68 }, { x: 238, y: 68 }] }],
};

describe("repository diagram exports", () => {
  it("makes a standalone SVG with every label escaped", () => {
    const svg = repoSvg(graph, layout, "acme/<shop>");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("acme/&lt;shop&gt;");
    expect(svg).toContain("Web &lt;app&gt;");
    expect(svg).not.toContain("<script>");
    expect(svg.match(/<polyline/g)).toHaveLength(1);
    expect(svg).toContain('width="448"');
  });

  it("makes a Mermaid flowchart with areas, quoted labels and labelled arrows", () => {
    const m = repoMermaid(graph);
    expect(m.split("\n")[0]).toBe("flowchart LR");
    expect(m).toContain('subgraph n_g_web["Web app"]');
    expect(m).toContain('n_ui["UI #quot;pages#quot; & script"]');
    expect(m).toContain('n_db[("Postgres")]');
    expect(m).toContain('n_ui -->|"reads"| n_db');
  });
});
