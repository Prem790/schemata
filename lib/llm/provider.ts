import { config } from "@/lib/config";
import { PlainError } from "@/lib/problems";

export type JsonRequest = {
  /** Which step this call is for; the mock provider uses it to pick a canned answer. */
  purpose: "requirements" | "spec" | "review" | "diagram" | "repair" | "route" | "intent" | "repo_understand" | "repo_map" | "repo_chat";
  system: string;
  user: string;
  jsonSchema: unknown;
  temperature: number;
  /** How much the model may "think" before answering. "none" is fastest. Mapped per model family. */
  thinking?: "none" | "low" | "medium" | "high";
  /** Overrides the default timeout for this call (e.g. a short cap on the optional design fix). */
  timeoutMs?: number;
  /** For purpose "diagram"/"repair": which diagram type is being produced. */
  diagramType?: string;
};

export type JsonResponse = {
  data: unknown;
  /** The model that actually answered (may be the fallback). */
  model?: string;
  tokensIn: number;
  tokensOut: number;
  ms: number;
  /** Attempts that failed before this answer (e.g. main model overloaded), with the time each one cost. */
  failedAttempts?: FailedAttempt[];
};

/** A try that gave no usable answer. Tokens are set when the provider charges for it all the same. */
export type FailedAttempt = { model: string; error: string; ms: number; tokensIn?: number; tokensOut?: number };

/** An answer we paid for but can't use: cut off, not JSON, far too long, or given up on after a timeout. */
export class WastedCallError extends Error {
  constructor(
    message: string,
    readonly tokensIn: number,
    readonly tokensOut: number,
    /** True when the model didn't answer in time; false when it did answer, but badly. */
    readonly timedOut = false,
  ) {
    super(message);
  }
}

/** Puts every failed try on the error a provider finally throws, so its cost can be recorded (see recordCalls). */
export function withAttempts(err: unknown, attempts: FailedAttempt[]): Error {
  const e = err instanceof Error ? err : new Error(String(err));
  return Object.assign(e, { failedAttempts: attempts });
}
export const attemptsOf = (err: unknown): FailedAttempt[] => (err as { failedAttempts?: FailedAttempt[] })?.failedAttempts ?? [];

/**
 * The most tokens an answer may use, thinking included: several times what a good answer needs, so a model that
 * rambles or loops is stopped instead of paid for.
 */
export const MAX_OUTPUT_TOKENS: Record<JsonRequest["purpose"], number> = {
  route: 4_000,
  intent: 8_000,
  repo_chat: 10_000,
  diagram: 16_000,
  repair: 16_000,
  review: 24_000,
  requirements: 24_000,
  repo_map: 32_000,
  spec: 40_000,
  repo_understand: 40_000,
};
/** The most text one call may send. The largest real one, a big repository with one repair, stays under 250,000. */
export const MAX_INPUT_CHARS = 400_000;
/** The longest answer accepted: no real design or map comes close. */
export const MAX_ANSWER_CHARS = 200_000;

export function checkInput(req: JsonRequest): void {
  if (req.system.length + req.user.length > MAX_INPUT_CHARS) throw new PlainError("This is too much text for one request. Start a new chat.");
}

/** What a call we stopped waiting for probably cost: what we sent, and the answer written until then (rough, on the high side). */
export function timeoutTokens(req: JsonRequest, ms: number): { tokensIn: number; tokensOut: number } {
  return { tokensIn: Math.ceil((req.system.length + req.user.length) / 3.5), tokensOut: Math.min(MAX_OUTPUT_TOKENS[req.purpose], Math.round(ms * 0.25)) };
}

/** The JSON in an answer, or a WastedCallError. */
export function parseAnswer(text: string, who: string, purpose: string, tokensIn: number, tokensOut: number, cutOff: boolean): unknown {
  if (cutOff) throw new WastedCallError(`${who} answer for the ${purpose} step was cut off (too long).`, tokensIn, tokensOut);
  if (text.length > MAX_ANSWER_CHARS) throw new WastedCallError(`${who} answer for the ${purpose} step was far too long.`, tokensIn, tokensOut);
  try {
    return JSON.parse(text);
  } catch {
    throw new WastedCallError(`${who} returned invalid JSON for the ${purpose} step.`, tokensIn, tokensOut);
  }
}

/** One interface for every LLM vendor, so switching Gemini → OpenAI/Claude is a config change. */
export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  generateJson(req: JsonRequest): Promise<JsonResponse>;
}

let cached: LlmProvider | null = null;
let cachedRepo: LlmProvider | null = null;

/**
 * The provider for repository analysis and repository chat: the same vendor (LLM_PROVIDER), with REPO_MODEL as the
 * model when it is set, so a stronger model can be tried without code changes.
 */
export async function getRepoProvider(): Promise<LlmProvider> {
  const model = config.repoModel;
  if (!model || config.llmProvider === "mock") return getProvider();
  if (cachedRepo?.model === model) return cachedRepo;
  if (config.llmProvider === "openai") {
    const { OpenAIProvider } = await import("./openai");
    cachedRepo = new OpenAIProvider(model);
  } else {
    const { GeminiProvider } = await import("./gemini");
    cachedRepo = new GeminiProvider(model);
  }
  return cachedRepo;
}

export async function getProvider(): Promise<LlmProvider> {
  if (cached) return cached;
  if (config.llmProvider === "mock") {
    const { MockProvider } = await import("./mock");
    cached = new MockProvider();
  } else if (config.llmProvider === "openai") {
    const { OpenAIProvider } = await import("./openai");
    cached = new OpenAIProvider();
  } else {
    const { GeminiProvider } = await import("./gemini");
    cached = new GeminiProvider();
  }
  return cached;
}

export class TimeoutError extends Error {}

/** Reject after `ms` milliseconds so one slow call can't hang a whole request. */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(`${label} timed out after ${ms} ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** Calls that return a whole design (or judge one): these get the longer design timeout. */
export function isDesignCall(purpose: JsonRequest["purpose"]): boolean {
  return purpose === "spec" || purpose === "requirements" || purpose === "review";
}
