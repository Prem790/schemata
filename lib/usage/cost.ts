import { config } from "@/lib/config";
import { type FailedAttempt, type JsonRequest, type LlmProvider, attemptsOf } from "@/lib/llm/provider";

/** USD per million tokens for one model. */
export type Price = { input: number; output: number };

export const AI_OFF_MESSAGE = "New designs, maps and answers are paused for now. Everything already made still opens.";

/** One model call, as recorded for cost tracking. */
export type LlmCall = {
  purpose: JsonRequest["purpose"];
  diagramType: string | null;
  model: string;
  tokensIn: number;
  tokensOut: number;
  ms: number;
  ok: boolean;
  /** null when no price is set for the model. */
  costUsd: number | null;
};

/**
 * Reads LLM_PRICES: "model=input/output" pairs in USD per million tokens, separated by commas or spaces, e.g.
 * "gpt-5.4-mini=0.25/2.00, gemini-3.8-flash=0.30/2.50". Bad entries are skipped (and logged), never fatal.
 */
export function parsePrices(raw: string | undefined): Record<string, Price> {
  const prices: Record<string, Price> = {};
  for (const entry of (raw ?? "").split(/[,\s]+/).filter(Boolean)) {
    const m = /^([^=]+)=(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(entry);
    if (!m) {
      console.warn(`[cost] ignoring LLM_PRICES entry "${entry}" (expected model=input/output)`);
      continue;
    }
    prices[m[1]] = { input: Number(m[2]), output: Number(m[3]) };
  }
  return prices;
}

/**
 * The price for a model: an exact match, else the longest configured name it starts with, so a dated name such as
 * "gpt-5.4-mini-2026-11-01" uses the price set for "gpt-5.4-mini".
 */
export function priceFor(model: string, prices: Record<string, Price>): Price | null {
  if (prices[model]) return prices[model];
  const prefix = Object.keys(prices)
    .filter((name) => model.startsWith(name))
    .sort((a, b) => b.length - a.length)[0];
  return prefix ? prices[prefix] : null;
}

/** Cost of one call in USD, or null when the model has no price. */
export function callCost(model: string, tokensIn: number, tokensOut: number, prices: Record<string, Price>): number | null {
  const p = priceFor(model, prices);
  if (!p) return null;
  return (tokensIn * p.input + tokensOut * p.output) / 1_000_000;
}

/**
 * The same provider, with every call recorded in `calls` (failed calls too, with the tokens they are charged for), priced with `prices`.
 * Wraps the provider for one request, so it sees every call the generation makes, however it ends.
 */
export function recordCalls(llm: LlmProvider, prices: Record<string, Price>): { llm: LlmProvider; calls: LlmCall[] } {
  const calls: LlmCall[] = [];
  const wrapped: LlmProvider = {
    name: llm.name,
    model: llm.model,
    async generateJson(req) {
      // The last gate: also stops what was already running when AI was switched off.
      if (config.aiOff) throw new Error(AI_OFF_MESSAGE);
      const started = Date.now();
      // Tries that failed but are charged all the same. Each is its own row, at its own model's price.
      const wasted = (attempts: FailedAttempt[]) => {
        for (const a of attempts) {
          const [tokensIn, tokensOut] = [a.tokensIn ?? 0, a.tokensOut ?? 0];
          if (!tokensIn && !tokensOut) continue;
          calls.push({ purpose: req.purpose, diagramType: req.diagramType ?? null, model: a.model, tokensIn, tokensOut, ms: a.ms, ok: false, costUsd: callCost(a.model, tokensIn, tokensOut, prices) });
        }
      };
      try {
        const res = await llm.generateJson(req);
        const model = res.model ?? llm.model;
        wasted(res.failedAttempts ?? []);
        calls.push({
          purpose: req.purpose,
          diagramType: req.diagramType ?? null,
          model,
          tokensIn: res.tokensIn,
          tokensOut: res.tokensOut,
          ms: Date.now() - started,
          ok: true,
          costUsd: callCost(model, res.tokensIn, res.tokensOut, prices),
        });
        return res;
      } catch (err) {
        const before = calls.length;
        wasted(attemptsOf(err));
        if (calls.length === before) calls.push({ purpose: req.purpose, diagramType: req.diagramType ?? null, model: llm.model, tokensIn: 0, tokensOut: 0, ms: Date.now() - started, ok: false, costUsd: 0 });
        throw err;
      }
    },
  };
  return { llm: wrapped, calls };
}

/** Totals for a run. Cost is null only when some call that used tokens has no price. */
export function summarize(calls: LlmCall[]) {
  const unpriced = calls.some((c) => c.costUsd === null && c.tokensIn + c.tokensOut > 0);
  return {
    llmCalls: calls.length,
    tokensIn: calls.reduce((n, c) => n + c.tokensIn, 0),
    tokensOut: calls.reduce((n, c) => n + c.tokensOut, 0),
    costUsd: unpriced ? null : calls.reduce((n, c) => n + (c.costUsd ?? 0), 0),
  };
}
