import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { config } from "@/lib/config";
import { type JsonRequest, type JsonResponse, type LlmProvider, withTimeout } from "./provider";

const RETRYABLE = new Set([429, 500, 503, 504]);
const BACKOFF_MS = [1500, 4000];

/** Gemini 2.x models take a token budget for thinking; Gemini 3+ models take a thinking level. */
function thinkingConfig(model: string, effort: JsonRequest["thinking"]) {
  if (!effort) return undefined;
  if (/gemini-2\./.test(model)) {
    const budget = { none: 0, low: 512, medium: 2048 }[effort];
    return { thinkingBudget: budget };
  }
  const level = { none: ThinkingLevel.MINIMAL, low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM }[effort];
  return { thinkingLevel: level };
}

/** Pull a readable message and HTTP status out of the SDK's error (its message is often a JSON string). */
export function describeGeminiError(err: unknown): { status?: number; message: string } {
  const e = err as { status?: number; message?: string };
  let message = e?.message ?? String(err);
  let status = typeof e?.status === "number" ? e.status : undefined;
  const jsonStart = message.indexOf("{");
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(message.slice(jsonStart)) as { error?: { code?: number; message?: string } };
      if (parsed.error?.message) message = parsed.error.message;
      if (!status && parsed.error?.code) status = parsed.error.code;
    } catch {
      /* keep the raw message */
    }
  }
  return { status, message };
}

export class GeminiProvider implements LlmProvider {
  readonly name = "gemini";
  readonly model: string;
  private readonly fallbackModel?: string;
  private readonly client: GoogleGenAI;

  constructor() {
    const apiKey = config.geminiApiKey;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not set. Add it to .env, or set LLM_PROVIDER=mock to try the app without a key.");
    }
    this.client = new GoogleGenAI({ apiKey });
    this.model = config.geminiModel;
    this.fallbackModel = config.geminiFallbackModel;
  }

  async generateJson(req: JsonRequest): Promise<JsonResponse> {
    const models = [this.model, ...(this.fallbackModel && this.fallbackModel !== this.model ? [this.fallbackModel] : [])];
    let lastError: unknown;

    for (const model of models) {
      for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
        try {
          return await this.call(model, req);
        } catch (err) {
          lastError = err;
          const { status } = describeGeminiError(err);
          const retryable = status !== undefined && RETRYABLE.has(status);
          if (!retryable || attempt === BACKOFF_MS.length) break;
          await new Promise((r) => setTimeout(r, BACKOFF_MS[attempt]));
        }
      }
      // Overloaded or failing: try the fallback model, if one is configured.
    }
    const { status, message } = describeGeminiError(lastError);
    throw new Error(status ? `Gemini error ${status}: ${message}` : message);
  }

  private async call(model: string, req: JsonRequest): Promise<JsonResponse> {
    const started = Date.now();
    const thinking = thinkingConfig(model, req.thinking);
    const request = this.client.models.generateContent({
      model,
      contents: req.user,
      config: {
        systemInstruction: req.system,
        temperature: req.temperature,
        responseMimeType: "application/json",
        responseJsonSchema: req.jsonSchema,
        ...(thinking ? { thinkingConfig: thinking } : {}),
      },
    });
    const timeout = req.purpose === "spec" ? config.specTimeoutMs : config.llmTimeoutMs;
    const res = await withTimeout(request, timeout, `Gemini ${req.purpose} call (${model})`);
    const text = res.text ?? "";
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`Gemini returned invalid JSON for the ${req.purpose} step.`);
    }
    return {
      data,
      model,
      tokensIn: res.usageMetadata?.promptTokenCount ?? 0,
      tokensOut: res.usageMetadata?.candidatesTokenCount ?? 0,
      ms: Date.now() - started,
    };
  }
}
