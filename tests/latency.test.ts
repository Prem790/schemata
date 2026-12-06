import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type GenerationEvent, runGeneration } from "@/lib/generation/orchestrator";
import { applySpecPatch } from "@/lib/generation/specPatch";
import { scopeNote, trimToScope, fillNote } from "@/lib/generation/specScope";
import { GeminiProvider } from "@/lib/llm/gemini";
import { MOCK_SPEC, MockProvider } from "@/lib/llm/mock";
import type { JsonRequest, LlmProvider } from "@/lib/llm/provider";
import type { RenderResult } from "@/lib/uml/render";

const okRender = async (): Promise<RenderResult> => ({ ok: true, svg: "<svg/>", ms: 1 });
const req: JsonRequest = { purpose: "diagram", system: "s", user: "u", jsonSchema: {}, temperature: 0 };

describe("Gemini fallback and circuit breaker", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "main-model";
    process.env.GEMINI_FALLBACK_MODEL = "backup-model";
    GeminiProvider.resetCircuit();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.GEMINI_FALLBACK_MODEL;
  });

  function provider(fail: (model: string) => boolean) {
    const p = new GeminiProvider();
    const calls: string[] = [];
    (p as unknown as { client: unknown }).client = {
      models: {
        generateContent: async ({ model }: { model: string }) => {
          calls.push(model);
          if (fail(model)) throw new Error(JSON.stringify({ error: { code: 503, message: "The model is overloaded", status: "UNAVAILABLE" } }));
          return { text: '{"plantuml":"@startuml\\nA -> B\\n@enduml"}', usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } };
        },
      },
    };
    return { p, calls };
  }

  it("gives the main model one quick retry, then uses the fallback and reports the time lost", async () => {
    const { p, calls } = provider((m) => m === "main-model");
    const pending = p.generateJson(req);
    await vi.runAllTimersAsync();
    const res = await pending;
    expect(calls).toEqual(["main-model", "main-model", "backup-model"]);
    expect(res.model).toBe("backup-model");
    expect(res.failedAttempts).toHaveLength(2);
    expect(res.failedAttempts![0].error).toContain("503");
    expect(res.failedAttempts!.reduce((n, f) => n + f.ms, 0)).toBeGreaterThanOrEqual(1000); // the 1 s retry wait
  });

  it("skips the main model for a while after it failed, so later calls pay nothing", async () => {
    const { p, calls } = provider((m) => m === "main-model");
    const first = p.generateJson(req);
    await vi.runAllTimersAsync();
    await first;
    calls.length = 0;
    const second = await p.generateJson(req);
    expect(calls).toEqual(["backup-model"]);
    expect(second.failedAttempts).toBeUndefined();
  });

  it("uses the main model again once it works", async () => {
    let down = true;
    const { p, calls } = provider((m) => m === "main-model" && down);
    const first = p.generateJson(req);
    await vi.runAllTimersAsync();
    await first;
    down = false;
    vi.advanceTimersByTime(5 * 60_000 + 1);
    calls.length = 0;
    const res = await p.generateJson(req);
    expect([calls, res.model]).toEqual([["main-model"], "main-model"]);
  });
});

describe("slow main model", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "main-model";
    process.env.GEMINI_FALLBACK_MODEL = "backup-model";
    process.env.FAILOVER_TIMEOUT_MS = "25000";
    GeminiProvider.resetCircuit();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.GEMINI_FALLBACK_MODEL;
    delete process.env.FAILOVER_TIMEOUT_MS;
  });

  it("gives up on a hanging main model after the failover timeout and uses the fallback", async () => {
    const p = new GeminiProvider();
    const calls: string[] = [];
    (p as unknown as { client: unknown }).client = {
      models: {
        generateContent: ({ model }: { model: string }) => {
          calls.push(model);
          if (model === "main-model") return new Promise(() => {}); // never answers
          return Promise.resolve({ text: '{"plantuml":"@startuml\\nA -> B\\n@enduml"}', usageMetadata: {} });
        },
      },
    };
    let settled = false;
    const pending = p.generateJson(req).finally(() => (settled = true));
    await vi.advanceTimersByTimeAsync(24_000);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1_500);
    const res = await pending;
    expect([calls, res.model]).toEqual([["main-model", "backup-model"], "backup-model"]);
    expect(res.failedAttempts?.[0].error).toMatch(/timed out after 25000 ms/);
  });
});

describe("every model fails", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "main-model";
    process.env.GEMINI_FALLBACK_MODEL = "backup-model";
    process.env.FAILOVER_TIMEOUT_MS = "25000";
    process.env.SPEC_TIMEOUT_MS = "45000";
    GeminiProvider.resetCircuit();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.GEMINI_FALLBACK_MODEL;
    delete process.env.FAILOVER_TIMEOUT_MS;
    delete process.env.SPEC_TIMEOUT_MS;
  });

  it("says what happened to each model, and gives up on the last one after the design timeout", async () => {
    const p = new GeminiProvider();
    (p as unknown as { client: unknown }).client = { models: { generateContent: () => new Promise(() => {}) } };
    const pending = p.generateJson({ ...req, purpose: "spec" }).catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(25_000 + 45_000 + 10);
    const err = (await pending) as Error;
    expect(err.message).toBe(
      "Every Gemini model failed (main-model: timed out after 25 s; backup-model: timed out after 45 s). Google may be overloaded; try again in a minute.",
    );
  });
});

describe("design fix as a patch", () => {
  it("replaces, adds and removes items by name, keeping everything else", () => {
    const patched = applySpecPatch(MOCK_SPEC, {
      goals: [], actors: [], externalSystems: [], dataStores: [], dataEntities: [], stateMachines: [], deployment: [],
      components: [
        { ...MOCK_SPEC.components.find((c) => c.name === "GapAnalyzer")!, responsibility: "Compares with the control register" },
        { name: "AlertService", kind: "service", responsibility: "Sends alerts", provides: ["AlertAPI"], requires: [] },
      ],
      interactions: [],
      assumptions: ["Alerts go by email"],
      remove: [{ section: "components", name: "impact assessor" }],
    });
    const names = patched.components.map((c) => c.name);
    expect(names).toContain("AlertService");
    expect(names).not.toContain("ImpactAssessor");
    expect(patched.components.find((c) => c.name === "GapAnalyzer")?.responsibility).toBe("Compares with the control register");
    expect(patched.components).toHaveLength(MOCK_SPEC.components.length); // +1 added, −1 removed
    expect(patched.dataEntities).toEqual(MOCK_SPEC.dataEntities);
    expect(patched.assumptions).toContain("Alerts go by email");
  });

  it("asks the model for a short patch instead of a whole design", async () => {
    const mock = new MockProvider();
    const calls: JsonRequest[] = [];
    const broken = { ...MOCK_SPEC, goals: [{ id: "G2", description: "Gap analysis", coveredBy: [] }] };
    const llm: LlmProvider = {
      name: "s",
      model: "s",
      async generateJson(r) {
        calls.push(r);
        if (r.purpose === "spec" && calls.filter((c) => c.purpose === "spec").length === 1) return { data: broken, tokensIn: 0, tokensOut: 0, ms: 1 };
        if (r.purpose === "spec") {
          // The patch: cover the goal.
          return { data: { goals: [{ id: "G2", description: "Gap analysis", coveredBy: ["GapAnalyzer", "ControlRegister"] }], actors: [], externalSystems: [], components: [], dataStores: [], dataEntities: [], interactions: [], stateMachines: [], deployment: [], assumptions: [], remove: [] }, tokensIn: 0, tokensOut: 0, ms: 1 };
        }
        return mock.generateJson(r);
      },
    };
    const events: GenerationEvent[] = [];
    await runGeneration("SEBI compliance with gap analysis", ["component"], { llm, render: okRender, emit: (e) => events.push(e) });
    const fix = calls.filter((c) => c.purpose === "spec")[1];
    expect(fix.user).toContain("Return JSON with only what changes");
    expect(Object.keys((fix.jsonSchema as { properties: object }).properties)).toContain("remove");
    const spec = events.find((e) => e.event === "spec");
    expect(spec?.event === "spec" && [spec.data.fixed, spec.data.spec.goals.find((g) => g.id === "G2")?.coveredBy.length]).toEqual([true, 2]);
    const done = events.find((e) => e.event === "done");
    expect(done?.event === "done" && done.data.breakdown?.specFixReasons[0]).toContain("Goal G2");
  });
});

describe("shorter design for the diagrams asked for", () => {
  it("asks to skip sections no requested diagram draws, and enforces it", () => {
    expect(scopeNote(["component", "sequence"])).toMatch(/empty list \[\] for: dataEntities.*stateMachines.*deployment/);
    expect(scopeNote(["class", "state", "deployment"])).toBe("");
    const trimmed = trimToScope(MOCK_SPEC, ["component", "sequence"]);
    expect([trimmed.dataEntities, trimmed.stateMachines, trimmed.deployment]).toEqual([[], [], []]);
    expect(trimmed.dataStores.every((d) => d.holds.length === 0)).toBe(true);
    expect(trimmed.components).toEqual(MOCK_SPEC.components);
    expect(trimToScope(MOCK_SPEC, ["class"]).dataEntities).toEqual(MOCK_SPEC.dataEntities);
  });

  it("asks an update to fill a section a newly requested diagram needs", () => {
    const lean = trimToScope(MOCK_SPEC, ["component"]);
    expect(fillNote(["component", "class"], lean)).toMatch(/Fill them now: dataEntities/);
    expect(fillNote(["component"], lean)).toBe("");
  });
});

describe("repair cap", () => {
  it("redraws a diagram with missing elements at most once, then shows what's still missing", async () => {
    const mock = new MockProvider();
    const calls: JsonRequest[] = [];
    const llm: LlmProvider = {
      name: "s",
      model: "s",
      async generateJson(r) {
        calls.push(r);
        // Every component draw leaves out the dashboard.
        if (r.diagramType === "component") {
          const res = await mock.generateJson(r);
          const code = (res.data as { plantuml: string }).plantuml.replace(/.*ComplianceDashboard.*\n/g, "");
          return { ...res, data: { plantuml: code } };
        }
        return mock.generateJson(r);
      },
    };
    const result = await runGeneration("SEBI compliance", ["component"], { llm, render: okRender, emit: () => {} });
    const d = result.diagrams[0];
    expect(calls.filter((c) => c.diagramType === "component").map((c) => c.purpose)).toEqual(["diagram", "repair"]);
    expect([d.status, d.repairs]).toEqual(["repaired", 1]);
    expect(d.missing).toContain("ComplianceDashboard");
  });
});

describe("quota exceeded on every model", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-key";
    process.env.GEMINI_MODEL = "main-model";
    process.env.GEMINI_FALLBACK_MODEL = "backup-model";
    GeminiProvider.resetCircuit();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("says plainly that the quota is used up", async () => {
    const p = new GeminiProvider();
    (p as unknown as { client: unknown }).client = {
      models: {
        generateContent: async () => {
          throw new Error(JSON.stringify({ error: { code: 429, message: "You exceeded your current quota", status: "RESOURCE_EXHAUSTED" } }));
        },
      },
    };
    const pending = p.generateJson(req).catch((e: Error) => e);
    await vi.runAllTimersAsync();
    const err = (await pending) as Error;
    expect(err.message).toMatch(/Gemini quota exceeded for main-model and backup-model\. Wait a minute/);
  });
});
