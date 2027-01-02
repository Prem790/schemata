// What holds when the model misbehaves: answers that cost money but are useless, drawings that try to read files, chats
// that never end, and the emergency stop.
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_HISTORY_CHARS, appendChange } from "@/lib/generation/update";
import { GeminiProvider } from "@/lib/llm/gemini";
import { OpenAIProvider } from "@/lib/llm/openai";
import { type JsonRequest, MAX_OUTPUT_TOKENS } from "@/lib/llm/provider";
import { renderPlantUml, renderPng, unsafeDrawing } from "@/lib/uml/render";
import { recordCalls, summarize } from "@/lib/usage/cost";

const req: JsonRequest = { purpose: "diagram", system: "s".repeat(350), user: "u", jsonSchema: {}, temperature: 0 };
const PRICES = { m: { input: 1, output: 10 } };
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  GeminiProvider.resetCircuit();
  OpenAIProvider.resetLearned();
});

describe("useless answers still cost money", () => {
  const openai = (body: object | "hang") => {
    vi.stubEnv("OPENAI_API_KEY", "x");
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body));
      return body === "hang" ? new Promise(() => {}) : Response.json({ usage: { prompt_tokens: 1000, completion_tokens: 50_000 }, ...body });
    });
    return { ...recordCalls(new OpenAIProvider("m"), PRICES), sent };
  };

  it.each([
    ["cut off", { choices: [{ message: { content: '{"a":' }, finish_reason: "length" }] }],
    ["not JSON", { choices: [{ message: { content: "Sure!" }, finish_reason: "stop" }] }],
    ["refused", { choices: [{ message: { refusal: "no" }, finish_reason: "stop" }] }],
    ["far too long", { choices: [{ message: { content: JSON.stringify("a".repeat(300_000)) }, finish_reason: "stop" }] }],
  ])("%s", async (_, body) => {
    const { llm, calls, sent } = openai(body);
    await expect(llm.generateJson(req)).rejects.toThrow();
    expect(calls).toHaveLength(1);
    expect(summarize(calls).costUsd).toBeCloseTo(0.501);
    expect(sent[0].max_completion_tokens).toBe(MAX_OUTPUT_TOKENS.diagram);
  });

  it("counts an estimate for a call it stopped waiting for", async () => {
    const { llm, calls } = openai("hang");
    await expect(llm.generateJson({ ...req, timeoutMs: 40 })).rejects.toThrow(/took too long/);
    expect(calls[0].ok).toBe(false);
    expect(calls[0].costUsd).toBeGreaterThan(0);
  });

  it("falls back to the old name of the limit on servers that don't know the new one", async () => {
    vi.stubEnv("OPENAI_API_KEY", "x");
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_: string, init: { body: string }) => {
      const b = JSON.parse(init.body);
      sent.push(b);
      if ("max_completion_tokens" in b) return Response.json({ error: { message: "unknown", param: "max_completion_tokens" } }, { status: 400 });
      return Response.json({ choices: [{ message: { content: "{}" } }] });
    });
    await new OpenAIProvider("m").generateJson(req);
    expect(sent.at(-1)!.max_tokens).toBe(MAX_OUTPUT_TOKENS.diagram);
  });

  it("charges the model that failed and the one that answered, and doesn't switch a model off for one bad answer", async () => {
    vi.stubEnv("GEMINI_API_KEY", "x");
    vi.stubEnv("GEMINI_FALLBACK_MODEL", "m-spare");
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const model = /models\/([^:]+)/.exec(String(input instanceof Request ? input.url : input))![1];
      seen.push(model);
      expect(JSON.parse(String(init?.body)).generationConfig.maxOutputTokens).toBe(MAX_OUTPUT_TOKENS.diagram);
      const good = model === "m-spare";
      return Response.json({
        candidates: [{ content: { parts: [{ text: good ? "{}" : '{"a":' }] }, finishReason: good ? "STOP" : "MAX_TOKENS" }],
        usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: good ? 100 : 16_000 },
      });
    });
    const { llm, calls } = recordCalls(new GeminiProvider("m"), PRICES);
    await llm.generateJson(req);
    expect(calls.map((c) => [c.model, c.ok, c.tokensOut])).toEqual([["m", false, 16_000], ["m-spare", true, 100]]);
    await llm.generateJson(req);
    expect(seen).toEqual(["m", "m-spare", "m", "m-spare"]);
  });
});

describe("drawings", () => {
  const draw = (body: string) => `@startuml\n${body}\n@enduml`;
  it.each(["!include /etc/hosts", "  !import x", "!$a = 1", "/' note '/ !include x", "A -> B : %getenv(\"HOME\")", "A -> B : %load_json (\"x\")", "A -> B : <img:http://x/a.png>", "A -> B : [[javascript:x go]]", "A -> B\n@enduml\n@startuml\nA -> C"])(
    "never sends %j to the drawing server",
    async (body) => {
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      expect((await renderPlantUml(draw(body))).ok).toBe(false);
      expect(await renderPng(draw(body))).toBeNull();
      expect(fetch).not.toHaveBeenCalled();
    },
  );
  it("leaves ordinary drawings alone", () => {
    for (const body of ["title 100% ready!", "A -> B : paid!\nnote right: it works!", "[*] --> Idle", "class A {\n  items: int[][]\n}", "A -> B : [[https://example.com docs]]", "skinparam dpi 150", "UC1 ..> UC2 : <<include>>"])
      expect(unsafeDrawing(draw(body)), body).toBeNull();
  });
});

describe("long chats", () => {
  it("keeps the first request and the newest changes, and stops growing", () => {
    let h = "A shop";
    for (let i = 0; i < 30; i++) h = appendChange(h, `change ${i} ${"word ".repeat(1500)}`);
    expect(h.length).toBeLessThan(MAX_HISTORY_CHARS + 200);
    expect(h.startsWith("A shop\n\n(Earlier changes are left out here.")).toBe(true);
    expect(h).toContain("change 29 ");
    expect(h).not.toContain("change 5 ");
    expect(h.match(/left out here/g)).toHaveLength(1);
  });
  it("changes nothing in a short one", () => {
    expect(appendChange(appendChange("A shop", "add search"), " add login ")).toBe("A shop\n\nRequested change: add search\n\nRequested change: add login");
  });
});

it("calls no model while AI is switched off", async () => {
  const generateJson = vi.fn(async () => ({ data: {}, tokensIn: 1, tokensOut: 1, ms: 1 }));
  const { llm } = recordCalls({ name: "x", model: "m", generateJson }, PRICES);
  vi.stubEnv("AI_OFF", "1");
  await expect(llm.generateJson(req)).rejects.toThrow(/paused/);
  expect(generateJson).not.toHaveBeenCalled();
  vi.stubEnv("AI_OFF", "");
  await llm.generateJson(req);
  expect(generateJson).toHaveBeenCalledOnce();
});
