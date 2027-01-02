import { config } from "@/lib/config";
import type { LlmProvider } from "@/lib/llm/provider";
import { plainMessage } from "@/lib/problems";
import {
  qualityRepairPrompt,
  diagramSystem,
  diagramUserPrompt,
  repairUserPrompt,
  SPEC_SYSTEM,
  specPatchPrompt,
  specUserPrompt,
  SPEC_UPDATE_RULES,
  ROUTE_SYSTEM,
  routeUserPrompt,
  specUpdatePrompt,
  diagramUpdatePrompt,
  INTENT_SYSTEM,
  intentUserPrompt,
  REVIEW_SYSTEM,
  reviewUserPrompt,
  reviewLine,
  diagramNotesPrompt,
} from "@/lib/llm/prompts";
import { ReviewOutput, ReviewOutputJsonSchema, type ReviewIssue } from "@/lib/schemas";
import { DesignSpec, DesignSpecJsonSchema, DiagramOutput, IntentOutput, IntentOutputJsonSchema, DiagramOutputJsonSchema, SpecPatch, SpecPatchJsonSchema, SpecUpdateOutput, SpecUpdateOutputJsonSchema } from "@/lib/schemas";
import { applySpecPatch } from "./specPatch";
import { fillNote, scopeNote, trimToScope } from "./specScope";
import { lintComponentDiagram, pruneUnusedInterfaces } from "@/lib/uml/componentLint";
import { lintSequenceDiagram } from "@/lib/uml/sequenceLint";
import { findMissing, requiredElements } from "@/lib/uml/coverage";
import { applyLayout } from "@/lib/uml/layout";
import { cleanPlantUml, fixKnownSyntax, precheck } from "@/lib/uml/precheck";
import type { RenderResult } from "@/lib/uml/render";
import type { DiagramType } from "@/lib/uml/types";
import { checkSpec, consolidateDatabases, normalizeFlows, participantNames, pruneUnused } from "./specCheck";
import { aboutDiagram, noteFor } from "@/lib/uml/about";
import { componentFromSpec, sequenceFromSpec } from "@/lib/uml/fromSpec";
import { OTHER_GENERATORS, canDrawFromSpec } from "@/lib/uml/fromSpecOther";
import { lintObjectDiagram } from "@/lib/uml/objectLint";
import { type Breakdown, createTimer } from "./timing";
import { type DiagramPlan, type ParentContext, appendChange, diffSpecs, isNewSystem, mentionedTypes, planDiagrams } from "./update";

export type Attempt = {
  code: string;
  error: string | null;
  line?: number;
  stage: "precheck" | "render" | "quality" | "llm";
  missing?: string[];
  issues?: string[];
  /**
   * The exact LLM call that produced this code: kept so each generation can later become an RL training
   * example (prompt → model output → reward). `output` is the model's own PlantUML, before our clean-up/layout.
   */
  request?: { purpose: "diagram" | "repair"; system: string; user: string; output?: string };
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
  /** new: drawn from scratch; updated: the previous version's diagram, edited; reused: carried over unchanged. */
  mode: "new" | "updated" | "reused";
  /** For updated/reused diagrams: the diagram in the previous version this one came from. */
  sourceDiagramId: string | null;
  /** 2-3 plain sentences from the model: what this diagram shows and how to read it. */
  explanation: string | null;
};

export type GenerationEvent =
  | {
      event: "started";
      data: { requestId: string; diagrams: { id: string; type: DiagramType }[]; model: string; parentVersionNo: number | null };
    }
  | {
      event: "spec";
      data: {
        spec: DesignSpec;
        ms: number;
        issues: string[];
        fixed: boolean;
        autoAdded: string[];
        /** Architect review: rounds run and the problems it still sees (high/medium), if any. */
        review?: { rounds: number; open: ReviewIssue[] };
        /**
         * Honest label for the design: validated (review ran, nothing open), warnings (only medium problems open),
         * open_problems (high-severity review findings or failed checks remain), checked (code checks only).
         */
        designStatus: DesignStatus;
        /** For updates: what changed compared with the previous version, and how each diagram is handled. */
        changes: string[];
        plan: { type: DiagramType; mode: "new" | "update" | "reuse"; reason?: string }[];
        /** new: first design; update: edited the previous version; new_system: unrelated request, designed from scratch. */
        relation: "new" | "update" | "new_system";
        /** The design line this version belongs to, the version it was built on, and its full request history. */
        lineNo: number;
        parentVersionNo: number | null;
        parentVersionId: string | null;
        effectivePrompt: string;
      };
    }
  | { event: "diagram_started"; data: { id: string; type: DiagramType } }
  | {
      event: "diagram_repairing";
      data: { id: string; type: DiagramType; attempt: number; reason: "syntax" | "quality"; error: string };
    }
  | { event: "diagram_completed"; data: DiagramResult }
  | { event: "diagram_failed"; data: DiagramResult }
  | { event: "error"; data: { message: string } }
  /** The follow-up was only a question: a text answer about the design, nothing redrawn. */
  | { event: "answer"; data: { text: string; parentVersionNo: number } }
  /** Sent by the API route, not the orchestrator: where this generation is saved (or why it isn't). */
  | { event: "conversation"; data: { conversationId: string; versionId: string; versionNo: number } }
  | { event: "notice"; data: { message: string } }
  /** Sent by the API route to guests: their chat so far as a signed token, and free designs left today. */
  | { event: "guest_state"; data: { token: string; remaining: number | null } }
  /** Where the design step is (requirements, design, review round…), shown while the user waits. */
  | { event: "progress"; data: { message: string } }
  | {
      event: "done";
      data: {
        status: "completed" | "partial" | "failed";
        timings: Record<string, number>;
        totalMs: number;
        /** Where the time went: routing, design, design fix, each diagram's draw/repairs/render, first diagram. */
        breakdown?: Breakdown;
      };
    };

export type DesignStatus = "validated" | "warnings" | "open_problems" | "checked";

export function designStatus(codeIssues: number, review?: { open: ReviewIssue[] }): DesignStatus {
  if (codeIssues > 0 || review?.open.some((i) => i.severity === "high")) return "open_problems";
  if (review?.open.length) return "warnings";
  return review ? "validated" : "checked";
}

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
  context?: ParentContext | ParentContext[] | null,
  /** Mistakes users flagged on earlier diagrams of each type, shown to the model so it avoids them now. */
  options?: { feedbackHints?: Partial<Record<DiagramType, string[]>> },
): Promise<{ status: "completed" | "partial" | "failed"; spec: DesignSpec | null; diagrams: DiagramResult[]; changes: string[]; answer?: string }> {
  const timer = createTimer();
  const started = timer.started;
  const outerEmit = deps.emit;
  deps = {
    ...deps,
    llm: timer.wrapLlm(deps.llm),
    emit: (e) => {
      if (e.event === "diagram_completed" || e.event === "diagram_failed") timer.diagramDone(e.data.type);
      outerEmit(e);
    },
  };
  const requestId = crypto.randomUUID();
  const ids = types.map((type) => ({ id: crypto.randomUUID(), type }));
  // The chat's design lines; the most recently worked-on one is the default starting point.
  const lines = (Array.isArray(context) ? context : context ? [context] : []).slice().sort((a, b) => a.lineNo - b.lineNo);
  const latest = lines.reduce<ParentContext | null>((m, l) => (!m || l.versionNo > m.versionNo ? l : m), null);
  const nextLine = lines.reduce((m, l) => Math.max(m, l.lineNo), 0) + 1;
  deps.emit({ event: "started", data: { requestId, diagrams: ids, model: deps.llm.model, parentVersionNo: latest?.versionNo ?? null } });

  let parent: ParentContext | null = latest;
  let relation: "new" | "update" | "new_system" = parent ? "update" : "new";
  // Several designs in this chat: work out which one the message is about (or whether it's another system).
  if (lines.length > 1) {
    const target = await routeToLine(lines, prompt, deps);
    if (target === 0) {
      parent = null;
      relation = "new_system";
    } else {
      parent = lines.find((l) => l.lineNo === target) ?? latest;
    }
  }
  // A follow-up that only asks something ("explain the timing diagram") is answered in text; nothing is redrawn.
  if (parent && relation === "update") {
    const answer = await answerIfQuestion(parent, prompt, deps);
    if (answer) {
      deps.emit({ event: "answer", data: { text: answer, parentVersionNo: parent.versionNo } });
      const breakdown = timer.breakdown([]);
      deps.emit({ event: "done", data: { status: "completed", timings: {}, totalMs: breakdown.totalMs, breakdown } });
      return { status: "completed", spec: parent.spec, diagrams: [], changes: [], answer };
    }
  }

  let lineNo = parent ? parent.lineNo : relation === "new_system" ? nextLine : 1;
  // For an update, checks and prompts see the original request plus every change so far.
  let history = parent ? appendChange(parent.effectivePrompt, prompt) : prompt;
  let specSystem = parent ? SPEC_SYSTEM + SPEC_UPDATE_RULES : SPEC_SYSTEM;

  const specStarted = Date.now();
  let spec: DesignSpec;
  let issues: string[] = [];
  let fixed = false;
  const autoAdded: string[] = [];
  let review: { rounds: number; open: ReviewIssue[] } | undefined;
  try {
    // One design call: it writes the short requirements (essentials, constraints, assumptions) and then the design.
    deps.emit({ event: "progress", data: { message: parent ? "Updating the design…" : "Designing the architecture…" } });
    if (parent) {
      const out = await updateSpec(parent, prompt, deps, types);
      spec = out.spec;
      if (isNewSystem(out.relation, parent.spec, spec)) {
        // An unrelated system in the same chat: design it on its own, as if it were the first message.
        relation = "new_system";
        parent = null;
        lineNo = nextLine;
        history = prompt;
        specSystem = SPEC_SYSTEM;
        spec = trimToScope(spec, types);
      }
    } else {
      // New design: only the sections the requested diagrams need (shorter answer = faster).
      spec = trimToScope(await buildSpec(prompt, deps, types), types);
    }
    if (!spec.requirements && parent?.spec.requirements) spec = { ...spec, requirements: parent.spec.requirements };

    // 2. Deterministic clean-ups (free, instant), then code checks + architect review, fixing in rounds.
    const cleaned = cleanUpSpec(spec, history);
    spec = cleaned.spec;
    autoAdded.push(...cleaned.notes);
    const result = await reviewAndFix(spec, history, specSystem, parent ? prompt : undefined, deps, timer, types);
    spec = result.spec;
    issues = result.issues;
    fixed = result.fixed;
    autoAdded.push(...result.notes);
    review = result.review;
    if (autoAdded.length) fixed = true;
  } catch (err) {
    deps.emit({ event: "error", data: { message: plainMessage(err, "The design couldn't be made from the AI's answer. Try again.") } });
    deps.emit({
      event: "done",
      data: { status: "failed", timings: { spec: Date.now() - specStarted }, totalMs: Date.now() - started, breakdown: timer.breakdown([]) },
    });
    return { status: "failed", spec: null, diagrams: [], changes: [] };
  }
  const specMs = Date.now() - specStarted;
  // Compare against the previous design normalized the same way, so older designs (saved before flows were
  // normalized) don't show spurious changes.
  const before = parent ? { ...parent, spec: normalizeFlows(parent.spec).spec } : null;
  const changes = before ? diffSpecs(before.spec, spec) : [];
  const plans: DiagramPlan[] = before ? planDiagrams(types, before, spec, prompt) : types.map((type) => ({ type, mode: "new" as const }));
  deps.emit({
    event: "spec",
    data: {
      spec,
      ms: specMs,
      issues,
      fixed,
      autoAdded: [...new Set(autoAdded)],
      ...(review ? { review } : {}),
      designStatus: designStatus(issues.filter((i) => !i.startsWith("Review (")).length, review),
      changes,
      plan: plans.map((p) => ({ type: p.type, mode: p.mode, ...(p.mode === "update" ? { reason: p.reason } : {}) })),
      relation,
      lineNo,
      parentVersionNo: parent?.versionNo ?? null,
      parentVersionId: parent?.versionId ?? null,
      effectivePrompt: history,
    },
  });

  const settled = await Promise.allSettled(
    ids.map(({ id, type }, i) => {
      const plan = plans[i];
      if (plan.mode === "reuse") return reuseDiagram(id, plan.source, spec, parent!.spec.title, deps);
      const base = plan.mode === "update" ? { previous: plan.source.plantuml!, sourceId: plan.source.id, change: prompt, changes } : undefined;
      return generateDiagram(id, type, history, spec, { ...deps, render: timer.wrapRender(type, deps.render) }, base, options?.feedbackHints?.[type] ?? []);
    }),
  );
  const diagrams = settled.map((s, i) =>
    s.status === "fulfilled"
      ? s.value
      : failedResult(ids[i].id, ids[i].type, plainMessage(s.reason, DRAW_FAILED)),
  );

  const okCount = diagrams.filter((d) => d.status !== "failed").length;
  const status = okCount === diagrams.length ? "completed" : okCount === 0 ? "failed" : "partial";
  const timings: Record<string, number> = { spec: specMs };
  for (const d of diagrams) timings[d.type] = d.latencyMs;
  const breakdown = timer.breakdown(diagrams.map((d) => ({ type: d.type, repairs: d.repairs, mode: d.mode })));
  deps.emit({ event: "done", data: { status, timings, totalMs: breakdown.totalMs, breakdown } });
  return { status, spec, diagrams, changes };
}

/** Which design line a follow-up refers to (0 = a different system). Falls back to the latest line on any failure. */
async function routeToLine(lines: ParentContext[], message: string, deps: Deps): Promise<number> {
  const latest = lines.reduce((m, l) => (l.versionNo > m.versionNo ? l : m));
  try {
    const res = await deps.llm.generateJson({
      purpose: "route",
      system: ROUTE_SYSTEM,
      user: routeUserPrompt(
        lines.map((l) => ({ lineNo: l.lineNo, versionNo: l.versionNo, title: l.spec.title, summary: l.spec.summary })),
        message,
      ),
      jsonSchema: { type: "object", properties: { design: { type: "integer" } }, required: ["design"] },
      temperature: 0,
      thinking: "none",
    });
    const n = Number((res.data as { design?: unknown }).design);
    return n === 0 || lines.some((l) => l.lineNo === n) ? n : latest.lineNo;
  } catch {
    return latest.lineNo;
  }
}

/** About six times the length the model is asked to keep to. */
const MAX_REPLY_CHARS = 6000;
const DRAW_FAILED = "The diagram couldn't be drawn from the AI's answer. Try again.";

/** Asks whether a follow-up is a question; returns the answer text for a question, null for a change (or on any error). */
async function answerIfQuestion(parent: ParentContext, message: string, deps: Deps): Promise<string | null> {
  try {
    // Show the model the code of the diagrams the message names, so it can explain what is actually drawn.
    const named = new Set(mentionedTypes(message));
    const res = await deps.llm.generateJson({
      purpose: "intent",
      system: INTENT_SYSTEM,
      user: intentUserPrompt(message, parent.spec, parent.diagrams.filter((d) => named.has(d.type))),
      jsonSchema: IntentOutputJsonSchema,
      temperature: 0,
      thinking: "none",
    });
    const out = IntentOutput.parse(res.data);
    return out.kind === "question" && out.answer.trim() ? out.answer.trim().slice(0, MAX_REPLY_CHARS) : null;
  } catch {
    return null; // when unsure, treat it as a change (the old behaviour)
  }
}

/** Puts the design's current title into a reused diagram's title line (e.g. after the system was renamed). */
export function retitle(code: string, oldTitle: string, newTitle: string): string {
  if (!oldTitle || oldTitle === newTitle) return code;
  return code.replace(/^(\s*title\s+)(.*)$/m, (line, head: string, text: string) => (text.includes(oldTitle) ? head + text.replace(oldTitle, newTitle) : line));
}

async function updateSpec(parent: ParentContext, change: string, deps: Deps, types: DiagramType[]): Promise<SpecUpdateOutput> {
  const res = await deps.llm.generateJson({
    purpose: "spec",
    system: SPEC_SYSTEM + SPEC_UPDATE_RULES,
    user: specUpdatePrompt(parent.effectivePrompt, parent.spec, change) + fillNote(types, parent.spec) + diagramNotesPrompt(types),
    jsonSchema: SpecUpdateOutputJsonSchema,
    temperature: 0.1,
    thinking: "low",
  });
  const wrapped = SpecUpdateOutput.safeParse(res.data);
  // Tolerate a bare spec (no wrapper): treat it as an update and let the overlap check decide.
  return wrapped.success ? wrapped.data : { relation: "update", spec: DesignSpec.parse(res.data) };
}

/**
 * Carries a diagram over from the previous version (its part of the design didn't change). If the system's title
 * changed, only the title line is updated and re-rendered: no model call.
 */
async function reuseDiagram(id: string, source: ParentContext["diagrams"][number], spec: DesignSpec, oldTitle: string, deps: Deps): Promise<DiagramResult> {
  let plantuml = source.plantuml;
  let svg = source.svg;
  if (plantuml) {
    const retitled = retitle(plantuml, oldTitle, spec.title);
    if (retitled !== plantuml) {
      const rendered = await deps.render(retitled).catch(() => null);
      if (rendered?.ok) {
        plantuml = retitled;
        svg = rendered.svg;
      }
    }
  }
  const result: DiagramResult = {
    id,
    type: source.type,
    status: source.status === "repaired" ? "ok" : source.status,
    plantuml,
    svg,
    error: null,
    required: requiredElements(source.type, spec),
    missing: source.missing,
    issues: source.issues,
    repairs: 0,
    attempts: [],
    latencyMs: 0,
    tokensIn: 0,
    tokensOut: 0,
    mode: "reused",
    // Point at the diagram the model actually drew, even across several reuses, so feedback reaches it.
    sourceDiagramId: source.mode === "reused" && source.sourceDiagramId ? source.sourceDiagramId : source.id,
    explanation: source.explanation ?? null,
  };
  deps.emit({ event: "diagram_completed", data: result });
  return result;
}

async function buildSpec(prompt: string, deps: Deps, types: DiagramType[]): Promise<DesignSpec> {
  const res = await deps.llm.generateJson({
    purpose: "spec",
    system: SPEC_SYSTEM,
    user: specUserPrompt(prompt) + scopeNote(types) + diagramNotesPrompt(types),
    jsonSchema: DesignSpecJsonSchema,
    temperature: 0.1,
    thinking: "low",
  });
  return DesignSpec.parse(res.data);
}

/** Free, deterministic corrections: one main database, consistent flows. */
function cleanUpSpec(input: DesignSpec, _history: string): { spec: DesignSpec; notes: string[] } {
  let spec = input;
  const notes: string[] = [];
  for (const step of [consolidateDatabases, normalizeFlows, pruneUnused]) {
    const patch = step(spec);
    spec = patch.spec;
    notes.push(...patch.notes);
  }
  return { spec, notes };
}

async function reviewDesign(spec: DesignSpec, history: string, change: string | undefined, deps: Deps): Promise<ReviewIssue[]> {
  try {
    const res = await deps.llm.generateJson({
      purpose: "review",
      system: REVIEW_SYSTEM,
      user: reviewUserPrompt(history, spec, change),
      jsonSchema: ReviewOutputJsonSchema,
      temperature: 0,
      thinking: "medium",
    });
    return ReviewOutput.parse(res.data).issues;
  } catch {
    return []; // a failed review never blocks the design; code checks still apply
  }
}

const blocking = (review: ReviewIssue[]) => review.filter((i) => i.severity !== "low");

/**
 * The design loop: code checks + an architect review find problems, one patch call fixes them, and the result is
 * checked again, for up to REVIEW_ROUNDS rounds. The best version seen is kept (fewest high-severity problems, then
 * medium ones, then code issues), so a fix that makes things worse is thrown away.
 */
async function reviewAndFix(
  input: DesignSpec,
  history: string,
  specSystem: string,
  change: string | undefined,
  deps: Deps,
  timer: ReturnType<typeof createTimer>,
  types: DiagramType[] = [],
): Promise<{ spec: DesignSpec; issues: string[]; fixed: boolean; notes: string[]; review?: { rounds: number; open: ReviewIssue[] } }> {
  const rounds = config.reviewRounds;
  const evaluate = async (spec: DesignSpec) => ({
    spec,
    code: checkSpec(spec, history),
    review: rounds > 0 ? await reviewDesign(spec, history, change, deps) : [],
  });
  const score = (x: { code: string[]; review: ReviewIssue[] }) =>
    x.review.filter((i) => i.severity === "high").length * 4 + x.review.filter((i) => i.severity === "medium").length * 2 + x.code.length;

  deps.emit({ event: "progress", data: { message: rounds > 0 ? "Architect review…" : "Checking the design…" } });
  let best = await evaluate(input);
  let current = best;
  let fixed = false;
  const notes: string[] = [];
  // With the review off, code issues still get one fix attempt (the previous behaviour).
  const maxFixes = Math.max(1, rounds);
  for (let round = 0; round < maxFixes; round++) {
    const problems = [...current.code, ...blocking(current.review).map((i) => `[${i.severity}] ${reviewLine(i)}`)];
    if (!problems.length) break;
    if (round === 0) timer.setSpecFixReasons(problems);
    deps.emit({
      event: "progress",
      data: { message: `Fixing ${problems.length} design problem${problems.length > 1 ? "s" : ""} (round ${round + 1} of ${maxFixes})…` },
    });
    let candidate: DesignSpec;
    try {
      // Ask only for the parts to add/change/remove (a short answer = a fast call), then merge it in code.
      const res = await deps.llm.generateJson({
        purpose: "spec",
        system: specSystem,
        user: specPatchPrompt(history, current.spec, problems),
        jsonSchema: SpecPatchJsonSchema,
        temperature: 0.1,
        thinking: "low",
        // Optional: never let a slow fix hold the user up (a timed-out fix cost a run 60 s for nothing).
        timeoutMs: config.fixTimeoutMs,
      });
      const patched = SpecPatch.safeParse(res.data);
      // Tolerate a model that returns a whole design instead of a patch.
      candidate = patched.success ? DesignSpec.parse(applySpecPatch(current.spec, patched.data)) : DesignSpec.parse(res.data);
      if (!candidate.requirements && current.spec.requirements) candidate = { ...candidate, requirements: current.spec.requirements };
      // The fix may add sections the requested diagrams don't use (e.g. entities); keep the design to its scope.
      if (types.length) candidate = trimToScope(candidate, types);
    } catch (err) {
      notes.push("The design fix didn't work; the problems below are still open.");
      break; // keep the best design so far; its remaining issues are reported
    }
    const cleaned = cleanUpSpec(candidate, history);
    const next = await evaluate(cleaned.spec);
    const before = current.code.length + blocking(current.review).length;
    const after = next.code.length + blocking(next.review).length;
    if (score(next) < score(best)) {
      best = next;
      fixed = true;
      notes.push(...cleaned.notes, `Design fix: ${before} → ${after} problem${after === 1 ? "" : "s"}.`);
    } else {
      notes.push(`Design fix not used: it left ${after} problem${after === 1 ? "" : "s"} (was ${before}).`);
    }
    current = best; // a fix that made things worse is dropped; the next round starts again from the best design
  }
  const open = blocking(best.review);
  return {
    spec: best.spec,
    issues: [...best.code, ...open.map((i) => `Review (${i.severity}): ${reviewLine(i)}`)],
    fixed,
    notes,
    ...(rounds > 0 ? { review: { rounds, open } } : {}),
  };
}

async function generateDiagram(
  id: string,
  type: DiagramType,
  prompt: string,
  spec: DesignSpec,
  deps: Deps,
  base?: { previous: string; sourceId: string; change: string; changes: string[] },
  feedbackHints: string[] = [],
): Promise<DiagramResult> {
  const started = Date.now();
  deps.emit({ event: "diagram_started", data: { id, type } });
  const required = requiredElements(type, spec);
  const attempts: Attempt[] = [];
  let tokensIn = 0;
  let tokensOut = 0;
  let repairs = 0;
  let qualityRepairs = 0;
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
      mode: base ? "updated" : "new",
      sourceDiagramId: base?.sourceId ?? null,
      explanation,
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

  let explanation: string | null = noteFor(type, spec);
  let lastRequest: Attempt["request"];
  const record = (a: Attempt) => attempts.push(lastRequest ? { ...a, request: lastRequest } : a);

  const ask = async (purpose: "diagram" | "repair", user: string) => {
    const system = diagramSystem(type);
    lastRequest = { purpose, system, user };
    const res = await deps.llm.generateJson({
      purpose,
      diagramType: type,
      system,
      user,
      jsonSchema: DiagramOutputJsonSchema,
      temperature: purpose === "diagram" ? 0.2 : 0,
      thinking: "none",
    });
    tokensIn += res.tokensIn;
    tokensOut += res.tokensOut;
    const parsed = DiagramOutput.parse(res.data);
    const output = parsed.plantuml;
    if (!explanation && parsed.explanation.trim()) explanation = parsed.explanation.trim();
    lastRequest = { purpose, system, user, output };
    const code = applyLayout(fixKnownSyntax(cleanPlantUml(output), type), type);
    // Component diagrams: drop interface circles nobody uses (free, instead of an LLM repair).
    return type === "component" ? pruneUnusedInterfaces(code).code : code;
  };

  // Component and sequence diagrams are drawn from the design by code, so they always match it and each other.
  // The model only draws them if the generated code ever fails to render.
  const codeDraws = (type === "component" || type === "sequence" || canDrawFromSpec(type, spec)) && config.codeDrawnTypes.includes(type);
  if (codeDraws) {
    const draw = () =>
      type === "component" ? componentFromSpec(spec) : type === "sequence" ? sequenceFromSpec(spec) : OTHER_GENERATORS[type as keyof typeof OTHER_GENERATORS](spec);
    const generated = applyLayout(draw(), type);
    const pre = precheck(generated, type);
    const rendered = pre ? null : await deps.render(generated);
    if (rendered?.ok) {
      explanation = aboutDiagram(type, spec);
      const missing = findMissing(generated, required);
      const issues = lintFor(type, generated, spec);
      record({ code: generated, error: null, stage: missing.length || issues.length ? "quality" : "render", missing, issues });
      return finish({ status: "ok", plantuml: generated, svg: rendered.svg, error: null, missing, issues });
    }
    if (rendered?.unavailable) {
      record({ code: generated, error: rendered.error, stage: "render" });
      return finish({ status: "failed", plantuml: generated, svg: null, error: rendered.error, missing: [] });
    }
    record({ code: generated, error: pre ?? rendered?.error ?? "render failed", line: rendered?.line, stage: pre ? "precheck" : "render" });
  }

  let code: string;
  try {
    code = await ask(
      "diagram",
      (base
        ? diagramUpdatePrompt(prompt, spec, required, base.previous, base.change, base.changes)
        : diagramUserPrompt(prompt, spec, required)) + feedbackNote(feedbackHints),
    );
  } catch (err) {
    record({ code: "", error: plainMessage(err, DRAW_FAILED), stage: "llm" });
    return finish({ status: "failed", plantuml: null, svg: null, error: plainMessage(err, DRAW_FAILED), missing: required });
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
        record({ code, error: rendered.error, stage: "render" });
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
      issues = lintFor(type, code, spec);
      const current = { code, svg, missing, issues };
      if (!best || score(current) < score(best)) best = current;
      const clean = missing.length === 0 && issues.length === 0;
      record({ code, error: null, stage: clean ? "render" : "quality", missing, issues });
      if (clean) return finishBest()!;
    } else {
      record({ code, error: syntaxError, line, stage: pre ? "precheck" : "render" });
    }

    // 3. Out of repair budget: return the best valid diagram, or fail.
    // A diagram that doesn't render may get up to MAX_REPAIR_ATTEMPTS fixes; one that renders but has gaps or
    // rule issues gets at most MAX_QUALITY_REPAIRS (default 1). Remaining notes are shown instead of redrawn again.
    if (repairs >= config.maxRepairAttempts || (svg && qualityRepairs >= config.maxQualityRepairs)) {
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
    if (reason === "quality") qualityRepairs++;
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
      record({ code, error: plainMessage(err, DRAW_FAILED), stage: "llm" });
      return (
        finishBest() ??
        finish({ status: "failed", plantuml: code, svg: null, error: plainMessage(err, DRAW_FAILED), missing: required })
      );
    }
  }
}

/** UML rule checks for the types we lint, including "nothing that isn't in the design". */
function lintFor(type: DiagramType, code: string, spec: DesignSpec): string[] {
  const known = [...participantNames(spec), ...spec.components.flatMap((c) => c.provides)];
  if (type === "component") return lintComponentDiagram(code, known);
  if (type === "sequence") return lintSequenceDiagram(code, known);
  if (type === "object") return lintObjectDiagram(code, spec);
  return [];
}

/** Short, capped note listing what users disliked before; empty when there is no feedback yet. */
function feedbackNote(hints: string[]): string {
  if (!hints.length) return "";
  return `\n\nUsers flagged these problems in earlier diagrams of this type. Avoid them:\n${hints.slice(0, 5).map((h) => `- ${h}`).join("\n")}`;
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
    mode: "new",
    sourceDiagramId: null,
    explanation: null,
  };
}
