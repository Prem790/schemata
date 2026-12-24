import type { LlmProvider } from "@/lib/llm/provider";
import type { RenderResult } from "@/lib/uml/render";

/**
 * Per-request latency measurement. Every LLM call and every PlantUML render is timed by wrapping the provider and
 * renderer, so the generation code itself doesn't change. The result is a breakdown saved with each version and used
 * by the benchmark (`npm run bench`).
 */

export type CallRecord = {
  purpose: "requirements" | "spec" | "review" | "diagram" | "repair" | "route" | "intent" | "repo_understand" | "repo_map" | "repo_chat";
  diagramType?: string;
  /** Milliseconds since the request started, and how long the call took. */
  startMs: number;
  ms: number;
  model?: string;
  tokensIn: number;
  tokensOut: number;
  ok: boolean;
  /** Time lost to failed attempts (e.g. main model overloaded) before this answer. */
  lostMs: number;
  fallbackErrors: string[];
};

export type DiagramTiming = {
  /** First LLM draw (or edit) of the diagram. */
  drawMs: number;
  /** Each repair call, in order. */
  repairMs: number[];
  /** All PlantUML renders for this diagram. */
  renderMs: number;
  /** From the request start until this diagram was finished. */
  doneAtMs: number;
  repairs: number;
  mode: "new" | "updated" | "reused";
};

export type Breakdown = {
  routingMs: number;
  /** The requirements call (constraints, decisions, domain rules) before the design. */
  requirementsMs: number;
  specMs: number;
  /** Architect review calls (all rounds). */
  reviewMs: number;
  /** Extra spec call(s) to fix gaps found by the checks; 0 when none was needed. */
  specFixMs: number;
  /** When the first diagram was ready (what the user waits for before seeing a picture). */
  firstDiagramMs: number | null;
  totalMs: number;
  diagrams: Record<string, DiagramTiming>;
  llmCalls: number;
  tokensIn: number;
  tokensOut: number;
  /** Models that actually answered; more than one means the fallback was used. */
  models: string[];
  /** Total time lost to failed model attempts and retry waits (inside the times above), and why. */
  lostToRetriesMs: number;
  retryErrors: string[];
  /** The design-check problems that triggered a design fix (empty when no fix was needed). */
  specFixReasons: string[];
};

export function createTimer() {
  const started = Date.now();
  const calls: CallRecord[] = [];
  const renders: Record<string, number> = {};
  const doneAt: Record<string, number> = {};
  let firstDiagramMs: number | null = null;
  let specFixReasons: string[] = [];

  const now = () => Date.now() - started;

  return {
    started,
    /** The same provider, with every call timed. */
    wrapLlm(llm: LlmProvider): LlmProvider {
      return {
        name: llm.name,
        model: llm.model,
        async generateJson(req) {
          const startMs = now();
          try {
            const res = await llm.generateJson(req);
            const failed = res.failedAttempts ?? [];
            calls.push({
              purpose: req.purpose, diagramType: req.diagramType, startMs, ms: now() - startMs, model: res.model ?? llm.model,
              tokensIn: res.tokensIn, tokensOut: res.tokensOut, ok: true,
              lostMs: failed.reduce((n, f) => n + f.ms, 0), fallbackErrors: failed.map((f) => `${f.model}: ${f.error}`),
            });
            return res;
          } catch (err) {
            calls.push({ purpose: req.purpose, diagramType: req.diagramType, startMs, ms: now() - startMs, tokensIn: 0, tokensOut: 0, ok: false, lostMs: 0, fallbackErrors: [] });
            throw err;
          }
        },
      };
    },
    /** A renderer that adds its time to one diagram type. */
    wrapRender(type: string, render: (code: string) => Promise<RenderResult>) {
      return async (code: string) => {
        const t = Date.now();
        try {
          return await render(code);
        } finally {
          renders[type] = (renders[type] ?? 0) + (Date.now() - t);
        }
      };
    },
    setSpecFixReasons(reasons: string[]) {
      specFixReasons = reasons;
    },
    /** Call when a diagram finishes (completed or failed). */
    diagramDone(type: string) {
      doneAt[type] = now();
      firstDiagramMs ??= doneAt[type];
    },
    breakdown(diagrams: { type: string; repairs: number; mode: "new" | "updated" | "reused" }[]): Breakdown {
      const specCalls = calls.filter((c) => c.purpose === "spec");
      const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
      const per: Record<string, DiagramTiming> = {};
      for (const d of diagrams) {
        const mine = calls.filter((c) => c.diagramType === d.type);
        per[d.type] = {
          drawMs: mine.find((c) => c.purpose === "diagram")?.ms ?? 0,
          repairMs: mine.filter((c) => c.purpose === "repair").map((c) => c.ms),
          renderMs: renders[d.type] ?? 0,
          doneAtMs: doneAt[d.type] ?? now(),
          repairs: d.repairs,
          mode: d.mode,
        };
      }
      return {
        routingMs: sum(calls.filter((c) => c.purpose === "route" || c.purpose === "intent").map((c) => c.ms)),
        requirementsMs: sum(calls.filter((c) => c.purpose === "requirements").map((c) => c.ms)),
        specMs: specCalls[0]?.ms ?? 0,
        reviewMs: sum(calls.filter((c) => c.purpose === "review").map((c) => c.ms)),
        specFixMs: sum(specCalls.slice(1).map((c) => c.ms)),
        firstDiagramMs,
        totalMs: now(),
        diagrams: per,
        llmCalls: calls.length,
        tokensIn: sum(calls.map((c) => c.tokensIn)),
        tokensOut: sum(calls.map((c) => c.tokensOut)),
        models: [...new Set(calls.filter((c) => c.ok && c.model).map((c) => c.model!))],
        lostToRetriesMs: sum(calls.map((c) => c.lostMs)),
        retryErrors: [...new Set(calls.flatMap((c) => c.fallbackErrors))].slice(0, 5),
        specFixReasons,
      };
    },
  };
}
