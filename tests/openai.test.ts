import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenAIProvider } from "@/lib/llm/openai";
import type { JsonRequest } from "@/lib/llm/provider";

const req: JsonRequest = { purpose: "diagram", system: "s", user: "u", jsonSchema: { type: "object" }, temperature: 0.2, thinking: "none" };
const ok = (content: unknown) =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 5 } }), { status: 200 });
const fail = (status: number, message: string, param?: string) => new Response(JSON.stringify({ error: { message, param } }), { status });

describe("OpenAI provider", () => {
  const bodies: Record<string, unknown>[] = [];
  beforeEach(() => {
    process.env.OPENAI_API_KEY = "sk-test";
    process.env.OPENAI_MODEL = "test-model";
    OpenAIProvider.resetLearned();
    bodies.length = 0;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const stubFetch = (...responses: Response[]) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        bodies.push(JSON.parse(init.body));
        return responses.shift() ?? ok({ plantuml: "@startuml\nA -> B\n@enduml" });
      }),
    );

  it("asks for JSON matching the schema and returns the parsed answer with token counts", async () => {
    stubFetch(ok({ plantuml: "@startuml\nA -> B\n@enduml", explanation: "x" }));
    const res = await new OpenAIProvider().generateJson(req);
    expect(res.data).toEqual({ plantuml: "@startuml\nA -> B\n@enduml", explanation: "x" });
    expect([res.model, res.tokensIn, res.tokensOut]).toEqual(["test-model", 12, 5]);
    expect(bodies[0].response_format).toMatchObject({ type: "json_schema", json_schema: { schema: { type: "object" }, strict: false } });
    expect(bodies[0].reasoning_effort).toBe("none");
  });

  it("drops a setting the model rejects, retries, and never sends it to that model again", async () => {
    stubFetch(fail(400, "Unsupported parameter: 'temperature' is not supported with this model.", "temperature"));
    const p = new OpenAIProvider();
    await p.generateJson(req);
    await p.generateJson(req);
    expect(bodies.map((b) => "temperature" in b)).toEqual([true, false, false]);
  });

  it("adapts concurrent cold requests independently", async () => {
    stubFetch(fail(400, "unsupported", "temperature"), fail(400, "unsupported", "temperature"));
    const p = new OpenAIProvider();
    await Promise.all([p.generateJson(req), p.generateJson(req)]);
    expect(bodies.map((b) => "temperature" in b)).toEqual([true, true, false, false]);
  });

  it("retries an overloaded model with back-off, then answers", async () => {
    vi.useFakeTimers();
    stubFetch(fail(503, "overloaded"));
    const pending = new OpenAIProvider().generateJson(req);
    await vi.runAllTimersAsync();
    const res = await pending;
    expect(bodies).toHaveLength(2);
    expect(res.failedAttempts?.[0].error).toContain("503");
  });

  it("explains a quota problem plainly", async () => {
    vi.useFakeTimers();
    stubFetch(fail(429, "You exceeded your current quota"), fail(429, "quota"), fail(429, "quota"));
    const pending = new OpenAIProvider().generateJson(req).catch((e: Error) => e);
    await vi.runAllTimersAsync();
    expect(((await pending) as Error).message).toMatch(/OpenAI rate limit or quota reached for test-model/);
  });
});
