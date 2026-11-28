import { config } from "@/lib/config";
import type { LlmProvider } from "@/lib/llm/provider";
import {
  qualityRepairPrompt,
  diagramSystem,
  diagramUserPrompt,
  repairUserPrompt,
  SPEC_SYSTEM,
  specFixPrompt,
  specUserPrompt,
} from "@/lib/llm/prompts";
import { DesignSpec, DesignSpecJsonSchema, DiagramOutput, DiagramOutputJsonSchema } from "@/lib/schemas";
import { lintComponentDiagram } from "@/lib/uml/componentLint";
import { findMissing, requiredElements } from "@/lib/uml/coverage";
import { applyLayout } from "@/lib/uml/layout";
import { cleanPlantUml, fixKnownSyntax, precheck } from "@/lib/uml/precheck";
import type { RenderResult } from "@/lib/uml/render";
import type { DiagramType } from "@/lib/uml/types";
import { checkSpec, consolidateDatabases, ensureExistingSetup } from "./specCheck";

export type Attempt = {
  code: string;
  error: string | null;
  line?: number;
  stage: "precheck" | "render" | "quality" | "llm";
  missing?: string[];
  issues?: string[];
};

export type DiagramResult = {
  id: string;
  type: DiagramType;
  status: "ok" | "repaired" | "failed";
  plantuml: string | null;
  svg: string | null;
  error: string | null;
  /** Elements from the spec this diagram had to show, and any still missing. */
  required: string[];
  missing: string[];
  /** UML rule violations still present (e.g. an interface nobody uses). */
  issues: string[];
  repairs: number;
  attempts: Attempt[];
  latencyMs: number;
  tokensIn: number;
  tokensOut: number;
};

export type GenerationEvent =
  | { event: "started"; data: { requestId: string; diagrams: { id: string; type: DiagramType }[]; model: string } }
  | { event: "spec"; data: { spec: DesignSpec; ms: number; issues: string[]; fixed: boolean; autoAdded: string[] } }
  | { event: "diagram_started"; data: { id: string; type: DiagramType } }
  | {
      event: "diagram_repairing";
      data: { id: string; type: DiagramType; attempt: number; reason: "syntax" | "quality"; error: string };
    }
  | { event: "diagram_completed"; data: DiagramResult }
  | { event: "diagram_failed"; data: DiagramResult }
  | { event: "error"; data: { message: string } }
  /** Sent by the API route, not the orchestrator: where this generation is saved (or why it isn't). */
  | { event: "conversation"; data: { conversationId: string; versionId: string; versionNo: number } }
  | { event: "notice"; data: { message: string } }
  | {
      event: "done";
      data: { status: "completed" | "partial" | "failed"; timings: Record<string, number>; totalMs: number };
    };

export type Deps = {
  llm: LlmProvider;
  render: (code: string) => Promise<RenderResult>;
  emit: (e: GenerationEvent) => void;
};

/**
 * 1. Build a design spec, check it deterministically, and fix it once if it has gaps.
 * 2. Generate every diagram in parallel from that spec. Each diagram goes through:
 *    pre-check → render (syntax judge) → coverage check (every required element present),
 *    with targeted LLM repairs for syntax errors or missing elements, up to MAX_REPAIR_ATTEMPTS.
 * One diagram failing never fails the others.
 */
export async function runGeneration(
  prompt: string,
  types: DiagramType[],
  deps: Deps,
): Promise<{ status: "completed" | "partial" | "failed"; spec: DesignSpec | null; diagrams: DiagramResult[] }> {
  const started = Date.now();
  const requestId = crypto.randomUUID();
  const ids = types.map((type) => ({ id: crypto.randomUUID(), type }));
  deps.emit({ event: "started", data: { requestId, diagrams: ids, model: deps.llm.model } });

  const specStarted = Date.now();
  let spec: DesignSpec;
  let issues: string[] = [];
  let fixed = false;
  let autoAdded: string[] = [];
  try {
    spec = await buildSpec(prompt, deps);
    issues = checkSpec(spec, prompt);
    if (issues.length > 0) {
      try {
        const res = await deps.llm.generateJson({
          purpose: "spec",
          system: SPEC_SYSTEM,
          user: specFixPrompt(prompt, spec, issues),
          jsonSchema: DesignSpecJsonSchema,
          temperature: 0.2,
          thinking: "low",
        });
        const candidate = DesignSpec.parse(res.data);
        const remaining = checkSpec(candidate, prompt);
        if (remaining.length < issues.length) {
          spec = candidate;
          issues = remaining;
          fixed = true;
        }
      } catch {
        // Keep the first spec; the remaining issues are reported to the UI.
      }
    }
    // Safety net: never draw a gap analysis with nothing to compare against.
    // Deterministic clean-ups: never draw a gap analysis with nothing to compare against, and keep one main database.
    for (const step of [(s: DesignSpec) => ensureExistingSetup(s, prompt), consolidateDatabases]) {
      const patch = step(spec);
      spec = patch.spec;
      autoAdded.push(...patch.notes);
    }
    if (autoAdded.length) {
      issues = checkSpec(spec, prompt);
      fixed = true;
    }
  } catch (err) {
    deps.emit({ event: "error", data: { message: `Could not build the design spec: ${(err as Error).message}` } });
    deps.emit({
      event: "done",
      data: { status: "failed", timings: { spec: Date.now() - specStarted }, totalMs: Date.now() - started },
    });
    return { status: "failed", spec: null, diagrams: [] };
  }
  const specMs = Date.now() - specStarted;
  deps.emit({ event: "spec", data: { spec, ms: specMs, issues, fixed, autoAdded } });

  const settled = await Promise.allSettled(ids.map(({ id, type }) => generateDiagram(id, type, prompt, spec, deps)));
  const diagrams = settled.map((s, i) =>
    s.status === "fulfilled"
      ? s.value
      : failedResult(ids[i].id, ids[i].type, (s.reason as Error)?.message ?? "Unknown error"),
  );

  const okCount = diagrams.filter((d) => d.status !== "failed").length;
  const status = okCount === diagrams.length ? "completed" : okCount === 0 ? "failed" : "partial";
  const timings: Record<string, number> = { spec: specMs };
  for (const d of diagrams) timings[d.type] = d.latencyMs;
  deps.emit({ event: "done", data: { status, timings, totalMs: Date.now() - started } });
  return { status, spec, diagrams };
}

async function buildSpec(prompt: string, deps: Deps): Promise<DesignSpec> {
  const res = await deps.llm.generateJson({
    purpose: "spec",
    system: SPEC_SYSTEM,
    user: specUserPrompt(prompt),
    jsonSchema: DesignSpecJsonSchema,
    temperature: 0.3,
    thinking: "low",
  });
  return DesignSpec.parse(res.data);
}

async function generateDiagram(
  id: string,
  type: DiagramType,
  prompt: string,
  spec: DesignSpec,
  deps: Deps,
): Promise<DiagramResult> {
  const started = Date.now();
  deps.emit({ event: "diagram_started", data: { id, type } });
  const required = requiredElements(type, spec);
  const attempts: Attempt[] = [];
  let tokensIn = 0;
  let tokensOut = 0;
  let repairs = 0;
  // Best diagram that rendered so far (fewest missing elements), returned if later repairs make things worse.
  let best: { code: string; svg: string; missing: string[]; issues: string[] } | null = null;
  const score = (b: { missing: string[]; issues: string[] }) => b.missing.length * 2 + b.issues.length;

  const finish = (
    partial: Pick<DiagramResult, "status" | "plantuml" | "svg" | "error" | "missing"> & { issues?: string[] },
  ): DiagramResult => {
    const result: DiagramResult = {
      id,
      type,
      ...partial,
      issues: partial.issues ?? [],
      required,
      repairs,
      attempts,
      latencyMs: Date.now() - started,
      tokensIn,
      tokensOut,
    };
    deps.emit({ event: partial.status === "failed" ? "diagram_failed" : "diagram_completed", data: result });
    return result;
  };
  const finishBest = () =>
    best
      ? finish({
          status: repairs === 0 ? "ok" : "repaired",
          plantuml: best.code,
          svg: best.svg,
          error: null,
          missing: best.missing,
          issues: best.issues,
        })
      : null;

  const ask = async (purpose: "diagram" | "repair", user: string) => {
    const res = await deps.llm.generateJson({
      purpose,
      diagramType: type,
      system: diagramSystem(type),
      user,
      jsonSchema: DiagramOutputJsonSchema,
      temperature: purpose === "diagram" ? 0.2 : 0,
      thinking: "none",
    });
    tokensIn += res.tokensIn;
    tokensOut += res.tokensOut;
    return applyLayout(fixKnownSyntax(cleanPlantUml(DiagramOutput.parse(res.data).plantuml), type), type);
  };

  let code: string;
  try {
    code = await ask("diagram", diagramUserPrompt(prompt, spec, required));
  } catch (err) {
    attempts.push({ code: "", error: (err as Error).message, stage: "llm" });
    return finish({ status: "failed", plantuml: null, svg: null, error: (err as Error).message, missing: required });
  }

  for (;;) {
    // 1. Syntax: pre-check, then the real renderer.
    const pre = precheck(code, type);
    let syntaxError: string | null = pre;
    let line: number | undefined;
    let svg: string | null = null;
    if (!pre) {
      const rendered = await deps.render(code);
      if (rendered.ok) {
        svg = rendered.svg;
      } else if (rendered.unavailable) {
        attempts.push({ code, error: rendered.error, stage: "render" });
        return finish({ status: "failed", plantuml: code, svg: null, error: rendered.error, missing: [] });
      } else {
        syntaxError = rendered.error;
        line = rendered.line;
      }
    }

    // 2. Quality: every required element from the spec is present, and UML rules are followed.
    let missing: string[] = [];
    let issues: string[] = [];
    if (svg) {
      missing = findMissing(code, required);
      issues = type === "component" ? lintComponentDiagram(code) : [];
      const current = { code, svg, missing, issues };
      if (!best || score(current) < score(best)) best = current;
      const clean = missing.length === 0 && issues.length === 0;
      attempts.push({ code, error: null, stage: clean ? "render" : "quality", missing, issues });
      if (clean) return finishBest()!;
    } else {
      attempts.push({ code, error: syntaxError, line, stage: pre ? "precheck" : "render" });
    }

    // 3. Out of repair budget: return the best valid diagram, or fail.
    if (repairs >= config.maxRepairAttempts) {
      return (
        finishBest() ??
        finish({
          status: "failed",
          plantuml: code,
          svg: null,
          error: `Could not produce valid PlantUML after ${repairs} repair attempt(s): ${syntaxError}`,
          missing: required,
        })
      );
    }

    // 4. Targeted repair.
    repairs++;
    const reason = svg ? "quality" : "syntax";
    const message = svg
      ? [missing.length ? `Missing: ${missing.join(", ")}` : "", ...issues].filter(Boolean).join(" | ")
      : (syntaxError ?? "unknown error");
    deps.emit({ event: "diagram_repairing", data: { id, type, attempt: repairs, reason, error: message } });
    try {
      code = await ask(
        "repair",
        svg ? qualityRepairPrompt(code, missing, issues, spec) : repairUserPrompt(code, syntaxError ?? "unknown error", line),
      );
    } catch (err) {
      attempts.push({ code, error: (err as Error).message, stage: "llm" });
      return (
        finishBest() ??
        finish({ status: "failed", plantuml: code, svg: null, error: (err as Error).message, missing: required })
      );
    }
  }
}

function failedResult(id: string, type: DiagramType, message: string): DiagramResult {
  return {
    id,
    type,
    status: "failed",
    plantuml: null,
    svg: null,
    error: message,
    required: [],
    missing: [],
    issues: [],
    repairs: 0,
    attempts: [],
    latencyMs: 0,
    tokensIn: 0,
    tokensOut: 0,
  };
}
