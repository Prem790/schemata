import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type GenerationEvent, runGeneration } from "@/lib/generation/orchestrator";
import { MOCK_SPEC, MockProvider } from "@/lib/llm/mock";
import type { JsonRequest, LlmProvider } from "@/lib/llm/provider";
import type { RenderResult } from "@/lib/uml/render";
import type { ParentContext } from "@/lib/generation/update";

const okRender = async (): Promise<RenderResult> => ({ ok: true, svg: "<svg></svg>", ms: 1 });
const EMPTY_PATCH = { goals: [], actors: [], externalSystems: [], components: [], dataStores: [], dataEntities: [], interactions: [], stateMachines: [], deployment: [], assumptions: [], remove: [] };
const HIGH = { severity: "high", problem: "Payment is captured before the merchant accepts, with no refund.", fix: "Pre-authorise, capture on acceptance, release on rejection." };

function scripted(answer: (req: JsonRequest, calls: JsonRequest[]) => unknown | undefined) {
  const mock = new MockProvider();
  const calls: JsonRequest[] = [];
  const llm: LlmProvider = {
    name: "s",
    model: "s",
    async generateJson(req) {
      calls.push(req);
      const data = answer(req, calls);
      return data !== undefined ? { data, tokensIn: 0, tokensOut: 0, ms: 1 } : mock.generateJson(req);
    },
  };
  return { llm, calls };
}

describe("default pipeline", () => {
  it("is one design call and no review, with component and sequence drawn by code", async () => {
    process.env.CODE_DRAWN_TYPES = "component,sequence";
    delete process.env.REVIEW_ROUNDS;
    const { llm, calls } = scripted(() => undefined);
    const result = await runGeneration("SEBI compliance monitoring", ["component", "sequence"], { llm, render: okRender, emit: () => {} });
    expect(calls.map((c) => c.purpose)).toEqual(["spec"]);
    expect(result.diagrams.every((d) => d.status === "ok")).toBe(true);
    process.env.REVIEW_ROUNDS = "0";
    process.env.CODE_DRAWN_TYPES = "";
  });
});

describe("design fix outcome is visible", () => {
  it("notes whether the fix was used and how many problems it left", async () => {
    process.env.CODE_DRAWN_TYPES = "component,sequence";
    const broken = { ...MOCK_SPEC, goals: [{ id: "G2", description: "Gap analysis", coveredBy: [] }] };
    const fixedGoal = { goals: [{ id: "G2", description: "Gap analysis", coveredBy: ["GapAnalyzer"] }] };
    let specCalls = 0;
    const { llm } = scripted((req) => (req.purpose === "spec" ? (specCalls++ === 0 ? broken : fixedGoal) : undefined));
    const events: GenerationEvent[] = [];
    await runGeneration("SEBI compliance monitoring", ["component"], { llm, render: okRender, emit: (e) => events.push(e) });
    const spec = events.find((e) => e.event === "spec");
    expect(spec?.event === "spec" && spec.data.autoAdded.join(" ")).toMatch(/Design fix: \d+ → 0 problems/);
    process.env.CODE_DRAWN_TYPES = "";
  });
});

describe("architect review loop (optional) and code-drawn diagrams", () => {
  beforeEach(() => {
    process.env.REVIEW_ROUNDS = "2";
    process.env.CODE_DRAWN_TYPES = "component,sequence";
  });
  afterEach(() => {
    process.env.REVIEW_ROUNDS = "0";
    process.env.CODE_DRAWN_TYPES = "";
  });

  it("runs design → review (when turned on), and draws component and sequence without a model call", async () => {
    const { llm, calls } = scripted(() => undefined);
    const events: GenerationEvent[] = [];
    const result = await runGeneration("SEBI compliance monitoring", ["component", "sequence"], { llm, render: okRender, emit: (e) => events.push(e) });
    expect(calls.map((c) => c.purpose)).toEqual(["spec", "review"]);
    expect(result.diagrams.map((d) => [d.type, d.status, d.missing, d.issues])).toEqual([
      ["component", "ok", [], []],
      ["sequence", "ok", [], []],
    ]);
    expect(result.diagrams[0].explanation).toContain("component diagram");
    const spec = events.find((e) => e.event === "spec");
    expect(spec?.event === "spec" && [spec.data.spec.requirements?.domain, spec.data.review]).toEqual([
      "Regulatory compliance monitoring (SEBI circulars)",
      { rounds: 2, open: [] },
    ]);
  });

  it("feeds high-severity review findings to the design fix, then reviews the fix", async () => {
    let reviews = 0;
    const { llm, calls } = scripted((req) => {
      if (req.purpose === "review") return { issues: reviews++ === 0 ? [HIGH, { severity: "low", problem: "naming", fix: "rename" }] : [] };
      if (req.purpose === "spec" && req.user.includes("Return JSON with only what changes")) {
        return { ...EMPTY_PATCH, assumptions: ["Payment is pre-authorised and captured on acceptance."] };
      }
      return undefined;
    });
    const events: GenerationEvent[] = [];
    await runGeneration("SEBI compliance monitoring", ["component"], { llm, render: okRender, emit: (e) => events.push(e) });
    expect(calls.map((c) => c.purpose)).toEqual(["spec", "review", "spec", "review"]);
    const fix = calls[2].user;
    expect(fix).toContain("[high] Payment is captured before the merchant accepts");
    expect(fix).not.toContain("naming"); // low-severity polish is not sent back for a redesign
    const spec = events.find((e) => e.event === "spec");
    expect(spec?.event === "spec" && [spec.data.fixed, spec.data.issues, spec.data.review?.open]).toEqual([true, [], []]);
  });

  it("keeps the best design and reports what the review still finds when fixes don't help", async () => {
    const { llm, calls } = scripted((req) => {
      if (req.purpose === "review") return { issues: [HIGH] };
      if (req.purpose === "spec" && req.user.includes("Return JSON with only what changes")) return EMPTY_PATCH;
      return undefined;
    });
    const events: GenerationEvent[] = [];
    await runGeneration("SEBI compliance monitoring", ["component"], { llm, render: okRender, emit: (e) => events.push(e) });
    expect(calls.filter((c) => c.purpose === "review")).toHaveLength(3); // initial + one after each of 2 fixes
    const spec = events.find((e) => e.event === "spec");
    expect(spec?.event === "spec" && spec.data.issues).toEqual([`Review (high): ${HIGH.problem} Fix: ${HIGH.fix}`]);
  });

  it("asks the review to verify that a follow-up change was actually made", async () => {
    const parent: ParentContext = {
      versionId: crypto.randomUUID(),
      versionNo: 1,
      lineNo: 1,
      effectivePrompt: "SEBI compliance monitoring",
      spec: structuredClone(MOCK_SPEC),
      diagrams: [],
    };
    const { llm, calls } = scripted(() => undefined);
    await runGeneration("Add a tracking flow for officers", ["component"], { llm, render: okRender, emit: () => {} }, parent);
    const review = calls.find((c) => c.purpose === "review")!;
    expect(review.user).toContain("latest change request");
    expect(review.user).toContain("Add a tracking flow for officers");
  });

  it("falls back to the model when the generated diagram does not render", async () => {
    let n = 0;
    const render = async (): Promise<RenderResult> => (n++ === 0 ? { ok: false, error: "Syntax Error?", line: 2, ms: 1 } : { ok: true, svg: "<svg></svg>", ms: 1 });
    const { llm, calls } = scripted(() => undefined);
    const result = await runGeneration("SEBI compliance monitoring", ["sequence"], { llm, render, emit: () => {} });
    expect(calls.some((c) => c.purpose === "diagram" && c.diagramType === "sequence")).toBe(true);
    expect(result.diagrams[0].status).not.toBe("failed");
    expect(result.diagrams[0].attempts[0].error).toBe("Syntax Error?");
  });
});
