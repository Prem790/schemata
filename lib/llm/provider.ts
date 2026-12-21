import { config } from "@/lib/config";

export type JsonRequest = {
  /** Which step this call is for; the mock provider uses it to pick a canned answer. */
  purpose: "requirements" | "spec" | "review" | "diagram" | "repair" | "route" | "intent" | "repo_analysis";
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
  failedAttempts?: { model: string; error: string; ms: number }[];
};

/** One interface for every LLM vendor, so switching Gemini → OpenAI/Claude is a config change. */
export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  generateJson(req: JsonRequest): Promise<JsonResponse>;
}

let cached: LlmProvider | null = null;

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

/** Reject after `ms` milliseconds so one slow call can't hang a whole request. */
export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms);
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
