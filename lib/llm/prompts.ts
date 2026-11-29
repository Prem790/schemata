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
Also write "explanation": 2-3 short sentences in plain English for someone new to UML: what this diagram shows for
THIS system and how to read it, naming one or two real elements from it. No markdown, no PlantUML.
Return JSON: {"plantuml": "<code>", "explanation": "<text>"}.`;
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

Return the corrected diagram as JSON {"plantuml": "<code>", "explanation": "<2-3 sentences>"}. Fix the error with the smallest change and keep the content the same. Do not include line numbers.`;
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
Return JSON {"plantuml": "<code>", "explanation": "<2-3 sentences>"}.`;
}

// ---- Follow-ups: a change, or just a question? ----

export const INTENT_SYSTEM = `You help a user who is working on a software design and its UML diagrams in a chat.
Decide what their new message is:
- "change": it asks to add, remove, modify, redraw, extend or correct anything (in the system or in a diagram),
  even if it is phrased as a question ("can you add caching?", "why no queue? add one").
- "question": it only asks to understand something: explain a diagram, why something is there, what an element
  means, how a flow works. Nothing should be redrawn.
For "question", write "answer": a clear, friendly explanation in plain English, at most about 150 words, based on
the design and diagram code given (name the real elements). Plain text only: no markdown, no backticks, no bold.
Start with one or two sentences; if a list helps, put each point on its own line starting with "- ". If the design
does not contain what they ask about, say so briefly. For "change", "answer" is "".
Return JSON {"kind": "change" | "question", "answer": "<text>"}.`;

export function intentUserPrompt(message: string, spec: DesignSpec, diagrams: { type: string; plantuml: string | null }[]): string {
  const code = diagrams
    .filter((d) => d.plantuml)
    .map((d) => `${d.type} diagram (PlantUML):\n${d.plantuml}`)
    .join("\n\n");
  return `Current design (JSON):
${JSON.stringify(spec)}
${code ? `\n${code}\n` : ""}
New message:
"""
${message}
"""`;
}

// ---- Updating an existing design (case 2) ----

export const SPEC_UPDATE_RULES = `
First decide "relation":
- "update" if the request changes, extends, removes or corrects something in THIS system (including requests
  about how one of its diagrams is drawn).
- "new_system" if it describes a different, unrelated system (e.g. a hotel booking app after an EV charging
  platform). Then ignore the current spec and design the new system from scratch with the rules above.
For "update", you are UPDATING an existing design, not starting over.
- Apply the requested change to the current spec and return the complete updated spec.
- Keep every element, name, flow and assumption the change does not affect exactly as it is (same spelling,
  same order). Do not rename or "improve" untouched parts.
- Add, remove or modify only what the change needs, and keep the spec consistent: goals and coveredBy,
  interactions (every component still appears in one), deployment hosts, data stores and entities.
- If the change is only about how one diagram is drawn (not about the system itself), return the spec unchanged.`;

export function specUpdatePrompt(history: string, spec: DesignSpec, change: string): string {
  return `Original request and earlier changes:
"""
${history}
"""

Current design spec (JSON):
${JSON.stringify(spec, null, 2)}

Requested change:
"""
${change}
"""

Return JSON {"relation": "update" | "new_system", "spec": <the full updated spec, or the new system's spec>}.`;
}

export function diagramUpdatePrompt(
  history: string,
  spec: DesignSpec,
  required: string[],
  previous: string,
  change: string,
  changes: string[],
): string {
  const checklist = required.length ? `\n\nThe diagram MUST include every one of these elements (same names): ${required.join(", ")}.` : "";
  const diff = changes.length ? `\n\nWhat changed in the design:\n${changes.map((c) => `- ${c}`).join("\n")}` : "";
  return `You are updating an existing diagram after a change request.

Requested change:
"""
${change}
"""${diff}

Current diagram:
${previous}

Updated design spec (JSON):
${JSON.stringify(spec, null, 2)}

Full request history:
"""
${history}
"""${checklist}

Edit the current diagram so it reflects the updated design and the requested change:
- Show EVERY part of the requested change that this diagram type can express: new elements and participants,
  removed ones gone, new links, a loop for periodic messages, new states and transitions. A change that is only
  half drawn is wrong.
- Keep everything that is still correct exactly as it is (names, order, layout hints) so the diagram stays familiar.
- Do not add skinparam lines.
Return JSON {"plantuml": "<the complete updated diagram>"}.`;
}

// ---- Several designs in one chat: which one does a follow-up refer to? ----

export const ROUTE_SYSTEM = `A chat contains several separate system designs. Decide which design the user's new message
is about. Answer with that design's number. Answer 0 only if the message describes a different system that is
none of them. A short change request ("add idle fees", "also support refunds") belongs to the design whose
domain it fits. Return only JSON.`;

export function routeUserPrompt(lines: { lineNo: number; versionNo: number; title: string; summary: string }[], message: string): string {
  return `Designs in this chat:
${lines.map((l) => `${l.lineNo}. ${l.title} (latest v${l.versionNo}): ${l.summary}`).join("\n")}

New message:
"""
${message}
"""

Return JSON {"design": <number of the design this message is about, or 0 for a different system>}.`;
}

// ---- Fast design fix: return a patch, not the whole design ----

export function specPatchPrompt(history: string, spec: DesignSpec, issues: string[]): string {
  return `Request:
"""
${history}
"""

Current design spec (JSON):
${JSON.stringify(spec, null, 2)}

This design has these problems:
${issues.map((i) => `- ${i}`).join("\n")}

Fix every problem with the SMALLEST change. Return JSON with only what changes:
- In each section, list only the items you add or modify. A modified item must be complete (all its fields), using
  the exact same name/id so it replaces the old one. Use [] for sections you don't touch.
- "remove": items to delete, as {"section": "<section>", "name": "<name, entity, node or goal id>"}.
- "assumptions": only new assumptions, or [].
Keep every name spelled exactly as in the current spec.`;
}
