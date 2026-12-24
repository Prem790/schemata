import { expect, it, vi, afterEach } from "vitest";
import { layoutGraph } from "@/lib/repo/layout";
import { opticsGraphV3 as graph } from "./fixtures/opticsGraphV3";

const faults = vi.hoisted(() => ({ grid: false, retry: false, calls: 0 }));
vi.mock("elkjs/lib/elk.bundled.js", async (importOriginal) => {
  const { default: Elk } =
    await importOriginal<typeof import("elkjs/lib/elk.bundled.js")>();
  return {
    default: class {
      layout(root: import("elkjs/lib/elk-api").ElkNode) {
        faults.calls++;
        if (
          root.layoutOptions?.["elk.partitioning.activate"] === "true" ||
          faults.retry
        )
          throw new Error("incompatible layer constraint");
        return new Elk().layout(root);
      }
    },
  };
});
vi.mock("@/lib/repo/layoutSearch", async (importOriginal) => {
  const search =
    await importOriginal<typeof import("@/lib/repo/layoutSearch")>();
  return {
    alternatives: (...args: Parameters<typeof search.alternatives>) => {
      if (faults.grid) throw new Error("router failed");
      return search.alternatives(...args);
    },
  };
});

afterEach(() => {
  Object.assign(faults, { grid: false, retry: false, calls: 0 });
});

it("keeps complete grid routes after a layer constraint failure", async () => {
  const layout = await layoutGraph(graph);
  expect(faults.calls).toBe(1);
  expect(Object.keys(layout.parts)).toHaveLength(graph.parts.length);
  expect(layout.edges).toHaveLength(graph.edges.length);
});
it("retries without partitions when both preferred routers fail", async () => {
  faults.grid = true;
  expect((await layoutGraph(graph)).width).toBeGreaterThan(0);
  expect(faults.calls).toBe(2);
});
it("rejects the analysis when no router succeeds", async () => {
  faults.grid = faults.retry = true;
  await expect(layoutGraph(graph)).rejects.toThrow("Could not lay out");
});
