import { z } from "zod";

/** Body of POST /api/generate. Matches the assignment's format; extra fields come later (user, conversation). */
export const GenerateRequest = z.object({
  prompt: z.string().trim().min(10, "Prompt is too short."),
  diagram_types: z.array(z.string().min(1)).min(1, "Choose at least one diagram type."),
  /** Continue an existing conversation (the next prompt becomes a new version). */
  conversation_id: z.string().uuid("conversation_id must be a UUID.").optional(),
  /** For API clients without the browser session: identifies (and creates) the user. */
  user_email: z.string().trim().email("user_email must be a valid email.").optional(),
  /** Guests: the chat so far, as the signed token the server returned last time (lets a follow-up update the design). */
  guest_state: z.string().max(3_000_000, "guest_state is too large.").optional(),
  /** Guests: the one-time Cloudflare Turnstile token from the page. */
  turnstile_token: z.string().max(4096).optional(),
});
export type GenerateRequest = z.infer<typeof GenerateRequest>;

/**
 * One message in a flow. A synchronous call (async = false) waits for its answer: `reply` is what comes back
 * ("" when nothing useful does, e.g. a write). The reply is drawn when the callee's own work is finished.
 */
export const Step = z.object({
  from: z.string(),
  to: z.string(),
  message: z.string(),
  async: z.boolean(),
  reply: z.string().optional(),
});
export type Step = z.infer<typeof Step>;

/** A different outcome after step `afterStep` (1-based) of a flow; the main path's remaining steps are the other branch. */
export const Alternative = z.object({
  afterStep: z.number().int(),
  /** Label of the main path from this point (e.g. "request approved"). */
  mainCondition: z.string(),
  /** Label of this branch (e.g. "request rejected or no answer in time"). */
  condition: z.string(),
  steps: z.array(Step),
  /** What the person who started the flow ends up with (e.g. "request cancelled, payment refunded"). */
  outcome: z.string(),
});
export type Alternative = z.infer<typeof Alternative>;

/**
 * The short "what must be true" part of a design, written by the design call itself: what we are building, the
 * essential parties and parts a system of this kind cannot work without, each measurable promise with the exact
 * events that start and stop it, and the assumptions made. Older saved designs may carry extra fields.
 */
export const Requirements = z.object({
  domain: z.string().default(""),
  /** What the system we are designing is, and what stays outside our boundary. */
  systemRole: z.string().default(""),
  /** Names of the design elements this kind of system cannot work without (people, outside parties, parts, stores). */
  essentials: z.array(z.string()).default([]),
  functional: z
    .array(
      z.object({
        id: z.string(),
        description: z.string(),
        source: z.enum(["explicit", "inferred"]).catch("inferred"),
        priority: z.enum(["must", "should"]).catch("must"),
      }),
    )
    .default([]),
  constraints: z
    .array(
      z.object({
        id: z.string(),
        description: z.string(),
        metric: z.string().default(""),
        startsAt: z.string(),
        endsAt: z.string(),
        budget: z.string(),
        /** How the budget splits across the phases between startsAt and endsAt. */
        stages: z.array(z.string()).default([]),
        onBreach: z.string(),
        source: z.enum(["explicit", "inferred"]).catch("inferred"),
      }),
    )
    .default([]),
  invariants: z.array(z.object({ id: z.string(), rule: z.string(), why: z.string() })).default([]),
  ambiguities: z
    .array(
      z.object({
        question: z.string(),
        options: z.array(z.string()),
        choice: z.string(),
        reason: z.string(),
        impact: z.enum(["high", "medium", "low"]).catch("medium"),
      }),
    )
    .default([]),
  assumptions: z.array(z.object({ statement: z.string(), reason: z.string(), impact: z.enum(["high", "medium", "low"]).catch("low") })).default([]),
  domainRules: z.array(z.string()).default([]),
  outOfScope: z.array(z.string()).default([]),
});
export type Requirements = z.infer<typeof Requirements>;

/**
 * The shared design spec. Every diagram is drawn from this, so names stay consistent across
 * diagrams, and the spec can be checked for completeness before any diagram is generated.
 */
export const DesignSpec = z.object({
  title: z.string(),
  summary: z.string(),
  /** The user's goals (e.g. their numbered asks), each mapped to the elements that deliver it. */
  goals: z.array(z.object({ id: z.string(), description: z.string(), coveredBy: z.array(z.string()) })),
  actors: z.array(z.object({ name: z.string(), description: z.string() })),
  externalSystems: z.array(z.object({ name: z.string(), description: z.string() })),
  components: z.array(
    z.object({
      name: z.string(),
      kind: z.enum(["ui", "service", "worker", "scheduler", "gateway", "library"]),
      responsibility: z.string(),
      provides: z.array(z.string()),
      requires: z.array(z.string()),
    }),
  ),
  dataStores: z.array(
    z.object({ name: z.string(), kind: z.enum(["database", "object-store", "queue", "cache", "search-index"]), holds: z.array(z.string()) }),
  ),
  dataEntities: z.array(
    z.object({
      name: z.string(),
      attributes: z.array(z.string()),
      relations: z.array(
        z.object({ target: z.string(), kind: z.enum(["has-many", "has-one", "belongs-to", "references"]), label: z.string() }),
      ),
    }),
  ),
  interactions: z.array(
    z.object({
      name: z.string(),
      /** primary: the main success path (one); supporting, scheduled, failure: the others. */
      kind: z.enum(["primary", "supporting", "scheduled", "failure"]).optional().catch(undefined),
      /** What starts the flow, and what is true when it ends. */
      trigger: z.string().optional(),
      outcome: z.string().optional(),
      /** Requirement ids (F1, C1, I1…) this flow delivers or enforces. Older designs have none. */
      satisfies: z.array(z.string()).optional(),
      steps: z.array(Step),
      /** Other outcomes at one point of the flow (rejected, failed, timed out). Each one ends the flow. */
      alternatives: z.array(Alternative).optional(),
    }),
  ),
  stateMachines: z.array(
    z.object({
      entity: z.string(),
      states: z.array(z.string()),
      transitions: z.array(z.object({ from: z.string(), to: z.string(), event: z.string() })),
    }),
  ),
  deployment: z.array(z.object({ node: z.string(), kind: z.string(), hosts: z.array(z.string()) })),
  assumptions: z.array(z.string()),
  /** What the design must satisfy: written by the requirements step and attached by code (not by the design call). */
  requirements: Requirements.optional(),
  /** "About this diagram", written for this design: one short note for each diagram asked for. Older designs have none. */
  diagramNotes: z.array(z.object({ diagram: z.string(), text: z.string() })).optional().catch(undefined),
});
export type DesignSpec = z.infer<typeof DesignSpec>;
export type Interaction = DesignSpec["interactions"][number];

export const DiagramOutput = z.object({
  plantuml: z.string().min(1),
  /** 2-3 plain sentences: what this diagram shows for this system and how to read it. */
  explanation: z.string().optional().default(""),
});
export type DiagramOutput = z.infer<typeof DiagramOutput>;

// JSON Schemas sent to the LLM as the response schema (structured output).
const str = { type: "string" };
const strArr = { type: "array", items: str };
const obj = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
});
const arr = (items: unknown) => ({ type: "array", items });

const StepJson = obj({ from: str, to: str, message: str, async: { type: "boolean" }, reply: str });

const impact = { type: "string", enum: ["high", "medium", "low"] };
/** The compact requirements the design call writes first (see Requirements). */
export const RequirementsJsonSchema = obj({
  systemRole: str,
  essentials: strArr,
  constraints: arr(obj({ id: str, description: str, startsAt: str, endsAt: str, budget: str, stages: strArr, onBreach: str })),
  assumptions: arr(obj({ statement: str, reason: str, impact })),
});

/** The architect review of a design: problems with severity and a concrete fix. */
export const ReviewOutput = z.object({
  issues: z.array(
    z.object({
      severity: z.enum(["high", "medium", "low"]),
      problem: z.string(),
      fix: z.string(),
    }),
  ),
});
export type ReviewOutput = z.infer<typeof ReviewOutput>;
export type ReviewIssue = ReviewOutput["issues"][number];
export const ReviewOutputJsonSchema = obj({
  issues: arr(obj({ severity: { type: "string", enum: ["high", "medium", "low"] }, problem: str, fix: str })),
});

export const DesignSpecJsonSchema = obj({
  title: str,
  summary: str,
  requirements: RequirementsJsonSchema,
  goals: arr(obj({ id: str, description: str, coveredBy: strArr })),
  actors: arr(obj({ name: str, description: str })),
  externalSystems: arr(obj({ name: str, description: str })),
  components: arr(
    obj({
      name: str,
      kind: { type: "string", enum: ["ui", "service", "worker", "scheduler", "gateway", "library"] },
      responsibility: str,
      provides: strArr,
      requires: strArr,
    }),
  ),
  dataStores: arr(
    obj({ name: str, kind: { type: "string", enum: ["database", "object-store", "queue", "cache", "search-index"] }, holds: strArr }),
  ),
  dataEntities: arr(
    obj({
      name: str,
      attributes: strArr,
      relations: arr(obj({ target: str, kind: { type: "string", enum: ["has-many", "has-one", "belongs-to", "references"] }, label: str })),
    }),
  ),
  interactions: arr(
    obj({
      name: str,
      kind: { type: "string", enum: ["primary", "supporting", "scheduled", "failure"] },
      trigger: str,
      outcome: str,
      satisfies: strArr,
      steps: arr(StepJson),
      alternatives: arr(obj({ afterStep: { type: "integer" }, mainCondition: str, condition: str, steps: arr(StepJson), outcome: str })),
    }),
  ),
  stateMachines: arr(obj({ entity: str, states: strArr, transitions: arr(obj({ from: str, to: str, event: str })) })),
  deployment: arr(obj({ node: str, kind: str, hosts: strArr })),
  assumptions: strArr,
  diagramNotes: arr(obj({ diagram: str, text: str })),
});

export const DiagramOutputJsonSchema = obj({ plantuml: str, explanation: str });

/** A follow-up is either a change to the design or just a question about it (answered in text, nothing redrawn). */
export const IntentOutput = z.object({
  kind: z.enum(["change", "question"]),
  answer: z.string().optional().default(""),
});
export type IntentOutput = z.infer<typeof IntentOutput>;
export const IntentOutputJsonSchema = obj({ kind: { type: "string", enum: ["change", "question"] }, answer: str });

/**
 * A small correction to a design: only the elements to add or replace (each one complete), plus what to remove.
 * Much shorter than a full design, so the "design fix" call is fast. Merged by code (lib/generation/specPatch.ts).
 */
const SPEC_SECTIONS = ["goals", "actors", "externalSystems", "components", "dataStores", "dataEntities", "interactions", "stateMachines", "deployment"] as const;
export type SpecSection = (typeof SPEC_SECTIONS)[number];
const shape = DesignSpec.shape;
/** Every section is optional (a missing one means "unchanged"), so one omitted section never throws the whole fix away. */
export const SpecPatch = z.object({
  goals: shape.goals.default([]),
  actors: shape.actors.default([]),
  externalSystems: shape.externalSystems.default([]),
  components: shape.components.default([]),
  dataStores: shape.dataStores.default([]),
  dataEntities: shape.dataEntities.default([]),
  interactions: shape.interactions.default([]),
  stateMachines: shape.stateMachines.default([]),
  deployment: shape.deployment.default([]),
  assumptions: shape.assumptions.default([]),
  /** The full new list of essentials, or [] to keep it as it is. */
  essentials: z.array(z.string()).default([]),
  remove: z.array(z.object({ section: z.enum(SPEC_SECTIONS), name: z.string() })).default([]),
});
export type SpecPatch = z.input<typeof SpecPatch>;
const specProps = (DesignSpecJsonSchema as { properties: Record<string, unknown> }).properties;
export const SpecPatchJsonSchema = obj({
  ...Object.fromEntries([...SPEC_SECTIONS, "assumptions"].map((k) => [k, specProps[k]])),
  essentials: strArr,
  remove: arr(obj({ section: { type: "string", enum: [...SPEC_SECTIONS] }, name: str })),
});

/** Answer to an update request: is it a change to this system, or a different system? Plus the resulting spec. */
export const SpecUpdateOutput = z.object({
  relation: z.enum(["update", "new_system"]),
  spec: DesignSpec,
});
export type SpecUpdateOutput = z.infer<typeof SpecUpdateOutput>;
export const SpecUpdateOutputJsonSchema = obj({
  relation: { type: "string", enum: ["update", "new_system"] },
  spec: DesignSpecJsonSchema,
});

export const FeedbackRequest = z.object({
  diagram_id: z.string().uuid("diagram_id must be a UUID."),
  rating: z.union([z.literal(1), z.literal(-1)]),
  tags: z.array(z.enum(["wrong-arrows", "missing-element", "wrong-diagram-type", "messy-layout", "did-not-render", "other"])).max(6).default([]),
  comment: z.string().trim().max(500).optional(),
});
