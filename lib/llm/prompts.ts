import type { DesignSpec } from "@/lib/schemas";
import { DIAGRAM_LABELS, type DiagramType, PLANTUML_GUIDE } from "@/lib/uml/types";

export const PROMPT_VERSION = "v3";

export const SPEC_SYSTEM = `You are a senior software architect. Turn the user's description into a complete, concrete
design spec. Several UML diagrams will be drawn from it, so it must be internally consistent.

Rules:
1. goals: one entry per thing the user explicitly asks for (their numbered items count as separate goals),
   plus "ingest/collect" style goals implied by the description. coveredBy lists the element names that deliver it.
2. Every input the system needs must come from a named element. If the user compares against something
   they already have (existing setup, current policies, legacy data), model where that lives as a data store
   or external system with a clear name (e.g. "ExistingControlsStore"), read it in the comparison step of an
   interaction, and list it in that goal's coveredBy. Never leave a source implicit.
3. externalSystems: everything outside the system boundary (regulator websites, third-party APIs, LLM/AI
   services, email/notification providers, identity providers).
4. components: 5 to 10, PascalCase names, one responsibility each. Include a ui component if users look at
   results, and a scheduler/worker if anything runs periodically ("pull the latest", "monitor").
   Roles are strict: a scheduler only triggers work (it calls a worker or puts a job on a queue); it never
   talks to external systems or data stores itself. Fetching, downloading and parsing belong to workers or
   services. A ui component reads and writes only through a service (it never talks to a data store or
   external system directly).
   If one worker would call three or more processing services in a row, decouple it: the worker puts a job
   on a queue (a dataStore of kind "queue") that a processing service consumes, or one orchestrating
   service owns the pipeline and the worker calls only that.
   Anything that runs on a schedule must run end to end on its own: the scheduler's flow reaches every
   processing step. The ui never starts processing steps; it reads results (and may record a review)
   through one reporting/query service.
   provides = interfaces it offers (e.g. "CircularIngestionAPI"); requires = interfaces, external systems or
   data stores it depends on, spelled exactly as declared.
5. dataStores: where data is persisted; holds = entity names. Use ONE main database for the system's own data
   (each pipeline step's output is a table in it, not a separate database). Add a separate store only for a
   different kind of data: an object-store for raw files, a queue, a cache, or the user's existing setup. Every data store and external system must be
   read or written in at least one interaction step.
6. dataEntities: the core domain objects with typed attributes ("publishedAt: Date") and relations.
7. interactions: the main end-to-end flow first, step by step (from, to, message, async). Every component
   must appear in at least one interaction. Include the actor seeing the result.
8. stateMachines: the lifecycle of the most important entity (e.g. a document moving through processing states).
9. deployment: runtime nodes and which components/data stores each hosts.
10. assumptions: anything you inferred.
Use exactly the same spelling for a name everywhere. Return only JSON matching the schema.`;

export function specUserPrompt(prompt: string): string {
  return `System description:\n"""\n${prompt}\n"""`;
}

export function specFixPrompt(prompt: string, spec: DesignSpec, issues: string[]): string {
  return `${specUserPrompt(prompt)}

Your previous design spec has these problems:
${issues.map((i) => `- ${i}`).join("\n")}

Previous spec:
${JSON.stringify(spec, null, 2)}

Return the corrected, complete spec. Keep everything that was correct; fix only what is listed.`;
}

export function diagramSystem(type: DiagramType): string {
  return `You are a UML expert who writes valid PlantUML. Draw a ${DIAGRAM_LABELS[type]} diagram.

${PLANTUML_GUIDE[type]}

General rules:
- Output exactly one diagram from @startuml to @enduml. No markdown fences, no prose.
- Start with a title line naming the system.
- Use names exactly as written in the design spec. Use an alias (as x) for long names.
- Follow UML semantics for this diagram type; do not turn it into a generic flowchart.
- Readable: clear labels on relationships, no duplicate elements.
- Do not use !include, !theme, !pragma or external files.
Return JSON: {"plantuml": "<code>"}.`;
}

export function diagramUserPrompt(prompt: string, spec: DesignSpec, required: string[]): string {
  const checklist = required.length
    ? `\n\nThis diagram MUST include every one of these elements (same names): ${required.join(", ")}.`
    : "";
  return `Original request:\n"""\n${prompt}\n"""\n\nDesign spec (JSON):\n${JSON.stringify(spec, null, 2)}${checklist}`;
}

function numbered(code: string): string {
  return code
    .split("\n")
    .map((l, i) => `${i + 1}: ${l}`)
    .join("\n");
}

export function repairUserPrompt(code: string, error: string, line?: number): string {
  const where = line ? ` on line ${line}` : "";
  return `This PlantUML failed to render${where}.
Error: ${error}

Code (line numbers added for reference only):
${numbered(code)}

Return the corrected diagram as JSON {"plantuml": "<code>"}. Fix the error with the smallest change and keep the content the same. Do not include line numbers.`;
}

export function qualityRepairPrompt(code: string, missing: string[], issues: string[], spec: DesignSpec): string {
  const problems = [
    ...(missing.length ? [`Missing required elements (use these exact names): ${missing.join(", ")}.`] : []),
    ...issues,
  ];
  return `This PlantUML renders, but it has these problems:
${problems.map((p) => `- ${p}`).join("\n")}

Current diagram:
${code}

Design spec (JSON):
${JSON.stringify(spec, null, 2)}

Fix every problem listed, keep everything else that is correct, and do not add skinparam lines.
Return JSON {"plantuml": "<code>"}.`;
}
