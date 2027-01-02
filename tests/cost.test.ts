import { describe, expect, it, vi } from "vitest";
import type { LlmProvider } from "@/lib/llm/provider";
import { callCost, parsePrices, priceFor, recordCalls, summarize } from "@/lib/usage/cost";

describe("model prices", () => {
  it("reads LLM_PRICES and skips bad entries", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(parsePrices("gpt-5.4-mini=0.25/2.00, gemini-3.8-flash=0.3/2.5 broken=1")).toEqual({
      "gpt-5.4-mini": { input: 0.25, output: 2 },
      "gemini-3.8-flash": { input: 0.3, output: 2.5 },
    });
    expect(warn).toHaveBeenCalledOnce();
    expect(parsePrices(undefined)).toEqual({});
    warn.mockRestore();
  });

  it("matches a dated model name to the longest configured prefix", () => {
    const prices = parsePrices("gpt-5.4=1/4 gpt-5.4-mini=0.25/2");
    expect(priceFor("gpt-5.4-mini-2026-11-01", prices)).toEqual({ input: 0.25, output: 2 });
    expect(priceFor("gpt-5.4", prices)).toEqual({ input: 1, output: 4 });
    expect(priceFor("claude-x", prices)).toBeNull();
  });

  it("prices a call per million tokens, or null without a price", () => {
    const prices = parsePrices("m=0.25/2");
    expect(callCost("m", 1_000_000, 500_000, prices)).toBeCloseTo(1.25);
    expect(callCost("m", 4000, 1000, prices)).toBeCloseTo(0.003);
    expect(callCost("other", 10, 10, prices)).toBeNull();
  });
});

describe("recordCalls", () => {
  const fake = (fail = false): LlmProvider => ({
    name: "fake",
    model: "main",
    generateJson: async (req) => {
      if (fail) throw new Error("overloaded");
      return { data: {}, model: req.purpose === "repair" ? "fallback" : "main", tokensIn: 1000, tokensOut: 200, ms: 5 };
    },
  });

  it("records every call with the model that answered and its cost", async () => {
    const { llm, calls } = recordCalls(fake(), parsePrices("main=1/10 fallback=2/20"));
    await llm.generateJson({ purpose: "spec", system: "", user: "", jsonSchema: {}, temperature: 0 });
    await llm.generateJson({ purpose: "repair", diagramType: "sequence", system: "", user: "", jsonSchema: {}, temperature: 0 });
    expect(calls.map((c) => [c.purpose, c.diagramType, c.model, c.ok])).toEqual([
      ["spec", null, "main", true],
      ["repair", "sequence", "fallback", true],
    ]);
    expect(calls[0].costUsd).toBeCloseTo(0.003);
    expect(calls[1].costUsd).toBeCloseTo(0.006);
    expect(summarize(calls)).toMatchObject({ llmCalls: 2, tokensIn: 2000, tokensOut: 400 });
    expect(summarize(calls).costUsd).toBeCloseTo(0.009);
  });

  it("records a failed call with no tokens and passes the error on", async () => {
    const { llm, calls } = recordCalls(fake(true), {});
    await expect(llm.generateJson({ purpose: "spec", system: "", user: "", jsonSchema: {}, temperature: 0 })).rejects.toThrow("The AI is busy");
    expect(calls).toMatchObject([{ purpose: "spec", ok: false, tokensIn: 0, tokensOut: 0, costUsd: 0 }]);
    expect(summarize(calls).costUsd).toBe(0);
  });

  it("reports no total cost when a call that used tokens has no price", async () => {
    const { llm, calls } = recordCalls(fake(), {});
    await llm.generateJson({ purpose: "spec", system: "", user: "", jsonSchema: {}, temperature: 0 });
    expect(summarize(calls).costUsd).toBeNull();
  });
});
