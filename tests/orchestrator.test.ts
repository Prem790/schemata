import { describe, expect, it } from "vitest";
import { type GenerationEvent, runGeneration } from "@/lib/generation/orchestrator";
import { MOCK_SPEC, MockProvider } from "@/lib/llm/mock";
import type { JsonRequest, LlmProvider } from "@/lib/llm/provider";
import type { RenderResult } from "@/lib/uml/render";

const PROMPT = "A compliance monitoring system for SEBI circulars";
const okRender = async (): Promise<RenderResult> => ({ ok: true, svg: "<svg></svg>", ms: 1 });

/** Wraps the mock so a test can override specific answers. */
function scripted(overrides: (req: JsonRequest, n: number) => unknown | undefined): LlmProvider & { calls: JsonRequest[] } {
  const mock = new MockProvider();
  const calls: JsonRequest[] = [];
  return {
    name: "scripted",
    model: "scripted",
    calls,
    async generateJson(req) {
      calls.push(req);
      const data = overrides(req, calls.length);
      return data !== undefined ? { data, tokensIn: 0, tokensOut: 0, ms: 1 } : mock.generateJson(req);
    },
  };
}

describe("runGeneration", () => {
  it("builds a consistent spec and renders complete diagrams without repairs", async () => {
    const events: GenerationEvent[] = [];
    const result = await runGeneration(PROMPT, ["sequence", "component"], {
      llm: new MockProvider(),
      render: okRender,
      emit: (e) => events.push(e),
    });
    expect(result.status).toBe("completed");
    expect(result.diagrams.map((d) => [d.status, d.missing])).toEqual([
      ["ok", []],
      ["ok", []],
    ]);
    const spec = events.find((e) => e.event === "spec");
    expect(spec?.event === "spec" && spec.data.issues).toEqual([]);
  });

  it("generates a complete profile diagram from the mock design", async () => {
    const result = await runGeneration(PROMPT, ["profile"], { llm: new MockProvider(), render: okRender, emit: () => {} });
    expect(result.diagrams[0].status).toBe("ok");
    expect(result.diagrams[0].missing).toEqual([]);
  });

  it("repairs a syntax error using the renderer's message", async () => {
    let renders = 0;
    const render = async (): Promise<RenderResult> =>
      ++renders === 1 ? { ok: false, error: "Syntax Error?", line: 3, ms: 1 } : { ok: true, svg: "<svg></svg>", ms: 1 };
    const llm = scripted(() => undefined);
    const result = await runGeneration(PROMPT, ["sequence"], { llm, render, emit: () => {} });
    expect(result.diagrams[0].status).toBe("repaired");
    expect(llm.calls.map((c) => c.purpose)).toEqual(["spec", "diagram", "repair"]);
    expect(llm.calls[2].user).toContain("Syntax Error?");
  });

  it("asks for missing elements when a valid diagram is incomplete", async () => {
    const incomplete = "@startuml\n[CircularFetcher] --> [ClauseParser]\n@enduml";
    const llm = scripted((req) => (req.purpose === "diagram" ? { plantuml: incomplete } : undefined));
    const events: GenerationEvent[] = [];
    const result = await runGeneration(PROMPT, ["component"], { llm, render: okRender, emit: (e) => events.push(e) });
    const repairCall = llm.calls.find((c) => c.purpose === "repair");
    expect(repairCall?.user).toMatch(/missing required elements/i);
    expect(repairCall?.user).toContain("ControlRegister");
    expect(result.diagrams[0].missing).toEqual([]);
    expect(events.some((e) => e.event === "diagram_repairing" && e.data.reason === "quality")).toBe(true);
  });

  it("fixes a spec that fails the consistency check", async () => {
    const broken = { ...MOCK_SPEC, goals: [{ id: "G2", description: "Gap analysis", coveredBy: [] }] };
    // First answer is broken; the fix call returns the consistent spec.
    const specCalls = () => llm.calls.filter((c) => c.purpose === "spec");
    const llm = scripted((req) => (req.purpose === "spec" ? (specCalls().length === 1 ? broken : MOCK_SPEC) : undefined));
    const events: GenerationEvent[] = [];
    await runGeneration(PROMPT, ["component"], { llm, render: okRender, emit: (e) => events.push(e) });
    expect(llm.calls.filter((c) => c.purpose === "spec")).toHaveLength(2);
    expect(specCalls()[1].user).toContain("not covered by any element");
    const spec = events.find((e) => e.event === "spec");
    expect(spec?.event === "spec" && spec.data.fixed).toBe(true);
  });

  it("returns the best valid diagram when repairs run out, without failing others", async () => {
    const render = async (code: string): Promise<RenderResult> =>
      code.includes('package "Compliance Monitor"') ? { ok: false, error: "bad", ms: 1 } : { ok: true, svg: "<svg></svg>", ms: 1 };
    const result = await runGeneration(PROMPT, ["sequence", "component"], {
      llm: new MockProvider(),
      render,
      emit: () => {},
    });
    expect(result.status).toBe("partial");
    expect(result.diagrams.find((d) => d.type === "component")?.status).toBe("failed");
    expect(result.diagrams.find((d) => d.type === "sequence")?.status).toBe("ok");
  });
});
