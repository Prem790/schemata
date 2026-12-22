import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { config } from "@/lib/config";
import { type JsonRequest, type JsonResponse, type LlmProvider, withTimeout, isDesignCall } from "./provider";

const RETRYABLE = new Set([429, 500, 503, 504]);
const BACKOFF_MS = [1500, 4000];
/** When a fallback exists, the main model gets one quick retry instead of the full back-off. */
const QUICK_BACKOFF_MS = [1000];
/** A model that is down (overloaded / not available) is skipped for this long, so requests stop paying for retries. */
const CIRCUIT_MS = 5 * 60_000;
const skipUntil = new Map<string, number>();

/** Gemini 2.x models take a token budget for thinking; Gemini 3+ models take a thinking level. */
function thinkingConfig(model: string, effort: JsonRequest["thinking"]) {
  if (!effort) return undefined;
  if (/gemini-2\./.test(model)) {
    const budget = { none: 0, low: 512, medium: 2048, high: 8192 }[effort];
    return { thinkingBudget: budget };
  }
  const level = { none: ThinkingLevel.MINIMAL, low: ThinkingLevel.LOW, medium: ThinkingLevel.MEDIUM, high: ThinkingLevel.HIGH }[effort];
  return { thinkingLevel: level };
}

/** Pull a readable message and HTTP status out of the SDK's error (its message is often a JSON string). */
/** "Gemini spec call (x) timed out after 25000 ms" → "timed out after 25 s"; "503 The model is overloaded…" stays short. */
function shortReason(error: string): string {
  const t = /timed out after (\d+) ms/.exec(error);
  if (t) return `timed out after ${Math.round(Number(t[1]) / 1000)} s`;
  return error.length > 80 ? `${error.slice(0, 77)}…` : error;
}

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

  /** `model`: another Gemini model than GEMINI_MODEL (for example REPO_MODEL); the fallback model stays. */
  constructor(model?: string) {
    const apiKey = config.geminiApiKey;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not set. Add it to .env, or set LLM_PROVIDER=mock to try the app without a key.");
    }
    this.client = new GoogleGenAI({ apiKey });
    this.model = model || config.geminiModel;
    this.fallbackModel = config.geminiFallbackModel;
  }

  async generateJson(req: JsonRequest): Promise<JsonResponse> {
    const configured = [this.model, ...(this.fallbackModel && this.fallbackModel !== this.model ? [this.fallbackModel] : [])];
    // Circuit breaker: skip a model that failed recently, as long as another one is left to try.
    const now = Date.now();
    const models = configured.filter((m, i) => i === configured.length - 1 || (skipUntil.get(m) ?? 0) <= now);
    const failedAttempts: NonNullable<JsonResponse["failedAttempts"]> = [];
    let lastError: unknown;

    for (const [i, model] of models.entries()) {
      const isLast = i === models.length - 1;
      const backoff = isLast ? BACKOFF_MS : QUICK_BACKOFF_MS;
      for (let attempt = 0; attempt <= backoff.length; attempt++) {
        const started = Date.now();
        try {
          const res = await this.call(model, req, !isLast);
          skipUntil.delete(model);
          return failedAttempts.length ? { ...res, failedAttempts } : res;
        } catch (err) {
          lastError = err;
          const { status, message } = describeGeminiError(err);
          const retryable = status !== undefined && RETRYABLE.has(status);
          const retry = retryable && attempt < backoff.length;
          const wait = retry ? backoff[attempt] : 0;
          // Time lost = the failed call itself + the wait before the next try.
          failedAttempts.push({ model, error: status ? `${status} ${message}`.slice(0, 160) : message.slice(0, 160), ms: Date.now() - started + wait });
          if (!retry) break;
          await new Promise((r) => setTimeout(r, wait));
        }
      }
      if (!isLast) {
        skipUntil.set(model, Date.now() + CIRCUIT_MS);
        const lost = failedAttempts.filter((f) => f.model === model).reduce((n, f) => n + f.ms, 0);
        console.warn(`[gemini] ${model} failed (${failedAttempts.at(-1)?.error}); using ${models[i + 1]} and skipping ${model} for ${CIRCUIT_MS / 60_000} min. Lost ${(lost / 1000).toFixed(1)}s.`);
      }
    }
    const { status, message } = describeGeminiError(lastError);
    // Every model hit its quota / rate limit: say so plainly instead of a raw API error.
    if (failedAttempts.length && failedAttempts.every((f) => f.error.startsWith("429"))) {
      const tried = [...new Set(failedAttempts.map((f) => f.model))].join(" and ");
      throw new Error(`Gemini quota exceeded for ${tried}. Wait a minute and try again, or check your plan and rate limits in Google AI Studio.`);
    }
    // Several models tried: say what happened to each, so "Google is slow" is obvious from the message.
    const tried = [...new Set(failedAttempts.map((f) => f.model))];
    if (tried.length > 1) {
      const each = tried.map((m) => `${m}: ${shortReason(failedAttempts.filter((f) => f.model === m).at(-1)!.error)}`).join("; ");
      throw new Error(`Every Gemini model failed (${each}). Google may be overloaded; try again in a minute.`);
    }
    throw new Error(status ? `Gemini error ${status}: ${message}` : message);
  }

  /** For tests: forget which models were skipped. */
  static resetCircuit() {
    skipUntil.clear();
  }

  private async call(model: string, req: JsonRequest, hasFallback = false): Promise<JsonResponse> {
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
    const full = req.timeoutMs ?? (isDesignCall(req.purpose) ? config.specTimeoutMs : config.llmTimeoutMs);
    // With a fallback waiting, don't sit on a slow main model for the full timeout: give up sooner and switch.
    const timeout = hasFallback ? Math.min(full, config.failoverTimeoutMs) : full;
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
      // Google bills thinking tokens as output, so they are counted with the answer.
      tokensOut: (res.usageMetadata?.candidatesTokenCount ?? 0) + (res.usageMetadata?.thoughtsTokenCount ?? 0),
      ms: Date.now() - started,
    };
  }
}
