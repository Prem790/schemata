import { config } from "@/lib/config";
import { type JsonRequest, type JsonResponse, type LlmProvider, withTimeout, isDesignCall } from "./provider";

const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const BACKOFF_MS = [1500, 4000];
/** Optional request settings; models differ in which they accept, so a rejected one is dropped and remembered. */
type OptionalParam = "temperature" | "reasoning_effort" | "response_format";
const OPTIONAL: OptionalParam[] = ["temperature", "reasoning_effort", "response_format"];
const unsupported = new Map<string, Set<OptionalParam>>();

class OpenAIError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly param?: string,
  ) {
    super(message);
  }
}

/**
 * OpenAI Chat Completions with Structured Outputs (a JSON schema for the answer), behind the same interface as
 * Gemini. Retries overloads/rate limits with back-off. Newer reasoning models reject some settings (temperature,
 * reasoning_effort): the first time a model rejects one, it is dropped for that model and the call is retried.
 */
export class OpenAIProvider implements LlmProvider {
  readonly name = "openai";
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  /** `model`: another OpenAI model than OPENAI_MODEL (for example REPO_MODEL). */
  constructor(model?: string) {
    const key = config.openaiApiKey;
    if (!key) throw new Error("OPENAI_API_KEY is not set. Add it to .env, or set LLM_PROVIDER=gemini.");
    this.apiKey = key;
    this.model = model || config.openaiModel;
    this.baseUrl = config.openaiBaseUrl;
  }

  /** For tests: forget which settings models rejected. */
  static resetLearned() {
    unsupported.clear();
  }

  async generateJson(req: JsonRequest): Promise<JsonResponse> {
    const failedAttempts: NonNullable<JsonResponse["failedAttempts"]> = [];
    let lastError: unknown;
    for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
      const started = Date.now();
      try {
        const res = await this.callAdapting(req);
        return failedAttempts.length ? { ...res, failedAttempts } : res;
      } catch (err) {
        lastError = err;
        const status = (err as OpenAIError).status;
        const retry = status !== undefined && RETRYABLE.has(status) && attempt < BACKOFF_MS.length;
        const wait = retry ? BACKOFF_MS[attempt] : 0;
        failedAttempts.push({ model: this.model, error: (err as Error).message.slice(0, 160), ms: Date.now() - started + wait });
        if (!retry) break;
        await new Promise((r) => setTimeout(r, wait));
      }
    }
    const e = lastError as OpenAIError;
    if (e?.status === 429) throw new Error(`OpenAI rate limit or quota reached for ${this.model}: ${e.message}`);
    throw lastError;
  }

  /** One call; if the model rejects an optional setting, drop it (and remember) and call again. */
  private async callAdapting(req: JsonRequest): Promise<JsonResponse> {
    // Concurrent requests may both have sent the same parameter before either response arrived.
    const retried = new Set<OptionalParam>();
    for (let i = 0; ; i++) {
      try {
        return await this.call(req);
      } catch (err) {
        const e = err as OpenAIError;
        const rejected = e.status === 400 ? OPTIONAL.find((p) => e.param === p || e.message.includes(`'${p}'`)) : undefined;
        if (!rejected || i >= OPTIONAL.length) throw err;
        const set = unsupported.get(this.model) ?? new Set<OptionalParam>();
        if (retried.has(rejected)) throw err;
        retried.add(rejected);
        set.add(rejected);
        unsupported.set(this.model, set);
        console.warn(`[openai] ${this.model} does not accept "${rejected}"; not sending it again.`);
      }
    }
  }

  private async call(req: JsonRequest): Promise<JsonResponse> {
    const started = Date.now();
    const skip = unsupported.get(this.model) ?? new Set<OptionalParam>();
    const body: Record<string, unknown> = {
      model: this.model,
      messages: [
        { role: "system", content: `${req.system}\n\nAnswer with one JSON object only.` },
        { role: "user", content: req.user },
      ],
      response_format: skip.has("response_format")
        ? { type: "json_object" }
        : { type: "json_schema", json_schema: { name: `${req.purpose}_output`, schema: req.jsonSchema, strict: false } },
    };
    if (!skip.has("temperature")) body.temperature = req.temperature;
    if (!skip.has("reasoning_effort") && req.thinking) body.reasoning_effort = req.thinking;

    const controller = new AbortController();
    const timeout = req.timeoutMs ?? (isDesignCall(req.purpose) ? config.specTimeoutMs : config.llmTimeoutMs);
    const request = fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    let res: Response;
    try {
      res = await withTimeout(request, timeout, `OpenAI ${req.purpose} call (${this.model})`);
    } catch (err) {
      controller.abort();
      throw err;
    }
    const payload = (await res.json().catch(() => null)) as {
      error?: { message?: string; param?: string };
      choices?: { message?: { content?: string | null; refusal?: string | null }; finish_reason?: string }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    } | null;
    if (!res.ok) {
      throw new OpenAIError(`OpenAI error ${res.status}: ${payload?.error?.message ?? res.statusText}`, res.status, payload?.error?.param ?? undefined);
    }
    const choice = payload?.choices?.[0];
    if (choice?.message?.refusal) throw new OpenAIError(`OpenAI refused the ${req.purpose} step: ${choice.message.refusal}`);
    if (choice?.finish_reason === "length") throw new OpenAIError(`OpenAI answer for the ${req.purpose} step was cut off (too long).`);
    const text = choice?.message?.content ?? "";
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new OpenAIError(`OpenAI returned invalid JSON for the ${req.purpose} step.`);
    }
    return {
      data,
      model: this.model,
      tokensIn: payload?.usage?.prompt_tokens ?? 0,
      tokensOut: payload?.usage?.completion_tokens ?? 0,
      ms: Date.now() - started,
    };
  }
}
