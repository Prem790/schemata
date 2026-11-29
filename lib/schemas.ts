import { z } from "zod";

/** Body of POST /api/generate. Matches the assignment's format; extra fields come later (user, conversation). */
export const GenerateRequest = z.object({
  prompt: z.string().trim().min(10, "Prompt is too short."),
  diagram_types: z.array(z.string().min(1)).min(1, "Choose at least one diagram type."),
  /** Continue an existing conversation (the next prompt becomes a new version). */
  conversation_id: z.string().uuid("conversation_id must be a UUID.").optional(),
  /** For API clients without the browser session: identifies (and creates) the user. */
  user_email: z.string().trim().email("user_email must be a valid email.").optional(),
});
export type GenerateRequest = z.infer<typeof GenerateRequest>;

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
      steps: z.array(z.object({ from: z.string(), to: z.string(), message: z.string(), async: z.boolean() })),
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
});
export type DesignSpec = z.infer<typeof DesignSpec>;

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

export const DesignSpecJsonSchema = obj({
  title: str,
  summary: str,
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
  interactions: arr(obj({ name: str, steps: arr(obj({ from: str, to: str, message: str, async: { type: "boolean" } })) })),
  stateMachines: arr(obj({ entity: str, states: strArr, transitions: arr(obj({ from: str, to: str, event: str })) })),
  deployment: arr(obj({ node: str, kind: str, hosts: strArr })),
  assumptions: strArr,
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
export const SpecPatch = DesignSpec.pick({
  goals: true, actors: true, externalSystems: true, components: true, dataStores: true,
  dataEntities: true, interactions: true, stateMachines: true, deployment: true, assumptions: true,
}).extend({
  remove: z.array(z.object({ section: z.enum(SPEC_SECTIONS), name: z.string() })),
});
export type SpecPatch = z.infer<typeof SpecPatch>;
const specProps = (DesignSpecJsonSchema as { properties: Record<string, unknown> }).properties;
export const SpecPatchJsonSchema = obj({
  ...Object.fromEntries([...SPEC_SECTIONS, "assumptions"].map((k) => [k, specProps[k]])),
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

export const SessionRequest = z.object({
  email: z.string().trim().email("Enter a valid email."),
  name: z.string().trim().max(80).optional(),
});

export const FeedbackRequest = z.object({
  diagram_id: z.string().uuid("diagram_id must be a UUID."),
  rating: z.union([z.literal(1), z.literal(-1)]),
  tags: z.array(z.enum(["wrong-arrows", "missing-element", "wrong-diagram-type", "messy-layout", "did-not-render", "other"])).max(6).default([]),
  comment: z.string().trim().max(500).optional(),
});
