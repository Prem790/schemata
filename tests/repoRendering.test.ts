import { describe, expect, it, vi } from "vitest";
import { layoutGraph, layoutQuality } from "@/lib/repo/layout";
import { diagramShapes } from "@/lib/repo/draw";
import { repoSvg } from "@/lib/repo/export";
import { frame, openingViewport } from "@/lib/repo/viewport";
import { SHEET } from "@/lib/repo/palette";
import type { RepoGraph } from "@/lib/repo/graph";
import { repoOgImage } from "@/lib/repo/ogImage";
import { servedAnalysis } from "@/lib/db/repos";

vi.mock("@/lib/db/pool", () => ({ dbEnabled: () => true }));
vi.mock("@/lib/db/repos", () => ({
  getRepo: async () => ({ owner: "owner", name: "example", id: "123", latestSha: "test" }),
  servedAnalysis: vi.fn(),
}));

const graph: RepoGraph = {
  summary: "Test graph",
  howItWorks: [],
  groups: [
    { id: "start", layer: "entry", kind: "api", label: "API" },
    { id: "jobs", layer: "core", kind: "worker", label: "Work" },
  ],
  parts: ["a", "b", "c", "d"].map((id, i) => ({
    id,
    kind: "code",
    group: i ? "jobs" : "start",
    label: i ? "Worker " + id : "Request handling",
    description: "",
    paths: ["src/" + id + ".ts"],
    fileCount: 1,
  })),
  edges: ["b", "c", "d"].map((to, i) => ({ from: "a", to, label: "runs " + to, secondary: i === 2, weight: 4 - i })),
};

describe("C+4 paper rendering", () => {
  it("assigns separate ports and routes every dependency deterministically", async () => {
    const first = await layoutGraph(graph);
    expect(await layoutGraph(graph)).toEqual(first);
    expect(layoutQuality(graph, first).throughBoxes).toBe(0);
    expect(new Set(first.edges.map((e) => JSON.stringify(e.points[0]))).size).toBe(3);
    for (const e of first.edges)
      for (const [i, p] of e.points.slice(1).entries()) {
        expect(p.x === e.points[i].x || p.y === e.points[i].y).toBe(true);
      }
  });
  it("preserves the reading size until the user explicitly fits a narrow viewport", () => {
    expect(openingViewport(1100, 390, 820, 620)).toEqual({ x: frame.phone, y: frame.phone, zoom: frame.phoneMinimum });
    const fitted = openingViewport(1100, 390, 820, 620, true);
    expect(fitted.zoom * 1100 + 2 * frame.phone).toBeLessThanOrEqual(391);
    expect(fitted.y + fitted.zoom * 820).toBeLessThanOrEqual(620 - frame.phone);
  });
  it.each(["light", "dark"] as const)("renders shared routes and a real %s link preview", async (theme) => {
    const layout = await layoutGraph(graph);
    const svg = repoSvg(graph, layout, "Test", { theme });
    expect(svg).toContain(SHEET[theme].bg);
    for (const e of diagramShapes(graph, layout).edges) {
      expect(svg.includes('d="' + e.d + '"')).toBe(!e.secondary);
    }
    vi.mocked(servedAnalysis).mockResolvedValue({ graph, layout } as NonNullable<Awaited<ReturnType<typeof servedAnalysis>>>);
    const image = await repoOgImage(Promise.resolve({ owner: "owner", repo: "example" }), theme);
    const bytes = Buffer.from(await image.arrayBuffer());
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    expect(bytes.readUInt32BE(16)).toBe(1200);
  });
});
