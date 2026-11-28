// Central place for environment-driven settings. Read lazily so tests can override process.env.

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const config = {
  get llmProvider(): "gemini" | "mock" {
    return process.env.LLM_PROVIDER === "mock" ? "mock" : "gemini";
  },
  get geminiApiKey(): string | undefined {
    return process.env.GEMINI_API_KEY || undefined;
  },
  get geminiModel(): string {
    return process.env.GEMINI_MODEL || "gemini-3.8-flash";
  },
  /** Optional second model used when the main one is overloaded or failing. */
  get geminiFallbackModel(): string | undefined {
    return process.env.GEMINI_FALLBACK_MODEL || undefined;
  },
  get specTimeoutMs(): number {
    return int("SPEC_TIMEOUT_MS", 90_000);
  },
  get plantumlUrl(): string {
    return (process.env.PLANTUML_URL || "http://localhost:8080").replace(/\/+$/, "");
  },
  get maxPromptChars(): number {
    return int("MAX_PROMPT_CHARS", 8000);
  },
  get maxDiagrams(): number {
    return int("MAX_DIAGRAMS_PER_REQUEST", 6);
  },
  get maxRepairAttempts(): number {
    return int("MAX_REPAIR_ATTEMPTS", 2);
  },
  get llmTimeoutMs(): number {
    return int("LLM_TIMEOUT_MS", 45_000);
  },
  get renderTimeoutMs(): number {
    return int("RENDER_TIMEOUT_MS", 10_000);
  },
};
