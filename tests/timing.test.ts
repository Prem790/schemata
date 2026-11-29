import { describe, expect, it } from "vitest";
import { type GenerationEvent, runGeneration } from "@/lib/generation/orchestrator";
import { MockProvider } from "@/lib/llm/mock";
import type { RenderResult } from "@/lib/uml/render";

describe("latency breakdown", () => {
  it("reports design, each diagram's draw/repairs/render, first diagram and totals", async () => {
    let renders = 0;
    // First sequence render fails once, to produce a repair.
    const render = async (code: string): Promise<RenderResult> => {
      await new Promise((r) => setTimeout(r, 5));
      return code.includes("participant") && ++renders === 1 ? { ok: false, error: "Syntax Error?", line: 2, ms: 5 } : { ok: true, svg: "<svg/>", ms: 5 };
    };
    const events: GenerationEvent[] = [];
    await runGeneration("SEBI compliance", ["sequence", "component"], { llm: new MockProvider(), render, emit: (e) => events.push(e) });
    const done = events.find((e) => e.event === "done");
    const b = done?.event === "done" ? done.data.breakdown! : null;
    expect(b).toBeTruthy();
    expect(b!.specMs).toBeGreaterThan(0);
    expect(b!.specFixMs).toBe(0);
    expect(b!.routingMs).toBe(0);
    expect(Object.keys(b!.diagrams).sort()).toEqual(["component", "sequence"]);
    expect(b!.diagrams.sequence.repairMs).toHaveLength(1);
    expect(b!.diagrams.sequence.renderMs).toBeGreaterThan(0);
    expect(b!.firstDiagramMs).toBeLessThanOrEqual(b!.totalMs);
    expect(b!.firstDiagramMs).toBeGreaterThanOrEqual(b!.specMs);
    expect(b!.llmCalls).toBe(4); // spec + 2 draws + 1 repair
    expect(b!.models).toEqual(["mock-model"]);
  });
});
