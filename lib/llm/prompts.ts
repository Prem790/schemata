import type { DesignSpec, Requirements, ReviewIssue } from "@/lib/schemas";
import { DIAGRAM_LABELS, type DiagramType, PLANTUML_GUIDE } from "@/lib/uml/types";

export const PROMPT_VERSION = "v7";

// ---- The design ----

export const SPEC_SYSTEM = `You are a principal software architect. Turn the user's request (often a single sentence) into a
clear, correct design at the level of a good architecture diagram: the main parts and how they talk, not a
detailed low-level design. Component and sequence diagrams are generated from it mechanically, so it must be
correct and consistent on its own.

Before writing, answer for yourself: who starts the main action and who fulfils it; which core entity moves
through a lifecycle and its main statuses; the happy path from request to successful completion; which outside
parties are needed; any deadline, price, location or capacity limit; the two most important ways the main flow
fails; and what must be undone if it fails after partial success. Everything the user stated must appear as
stated (never replace it with something else, e.g. cash payment stays cash). Interpret a common product the
usual way even when the request is short or literal: a ride app finds and assigns a nearby driver, shows the
driver arriving and the trip completing; a booking app shows what is available before the user picks it. The
primary flow reaches the core entity's real end state ("picked up" is not "delivered", "processing" is not
"ready"). Add only what the system cannot work
without; leave out optional extras (admin, analytics, recommendations, promotions, extra caches, queues or
databases) unless asked or required by a stated limit.

Then write "requirements" first:
1. systemRole: what WE are building and what stays outside our boundary. If the request mentions a platform,
   network or partner run by others, say which participant we are.
2. essentials: the names of the elements a system of this kind cannot work without: the people who use it, each
   outside party it depends on (e.g. whoever supplies, fulfils, pays, delivers), the core parts (e.g. search or
   catalog, the main business service), and the main database. Every name here must be declared below and must
   appear in a flow. Essentials first; nothing that isn't needed.
3. constraints: each measurable promise in the request (a time limit, latency, availability). startsAt and
   endsAt are the exact events that start and stop the clock; if the user didn't say, pick the usual meaning for
   this kind of system and also list it in assumptions. stages: your proposed split of the budget across the
   phases in between (a proposal, not a given fact). onBreach: what happens when it is at risk or broken. Empty
   if the request has no such promise.
4. assumptions: 3 to 5 choices you made that change the design (who we are, who does a job, when the clock
   starts…), each with a reason and impact. If money changes hands, either the design includes the payment party
   and its steps, or an assumption says payment is outside this design; never refund or capture with no payment
   party. Never present a guess as a fact.

Then the design:
5. goals: one per thing the user asked for (and one per constraint, id C1…); coveredBy lists the elements.
6. actors: the people who use the system. externalSystems: each outside party with ONE clear responsibility. When
   we deal with several parties, or several roles of one network, each is its own external system, never one box
   that does everything. Never give an outside party a capability the request doesn't imply.
   If we are one participant on a platform or network run by others (a payment network, a marketplace, an open
   commerce or booking network), the other participants (sellers, banks, logistics providers…) are reached
   THROUGH that network: we have one gateway to it, used for every message to and from them, never a separate
   direct channel. Show the network itself as an external system only if it does a job of its own (e.g. search).
7. components: 5 to 9, at the level of deployable parts (apps and services), PascalCase, one clear responsibility
   each. Kinds: ui (what a person uses; only calls our services), service (owns a business capability and its
   data), gateway (our adapter to an outside party or network, named after what it adapts, never the same name as
   the external system; ONE gateway per outside party, or per network when several parties are reached through
   it, used for every message to and from them), worker (background
   work from a queue or schedule), scheduler (only for real timetabled work; it only triggers a worker). One
   service owns each lifecycle (e.g. the order from creation to completion) and makes its writes; do not split one
   lifecycle across services. No admin, support, returns, analytics or audit parts unless asked.
   Declare only what the flows use: an element no flow uses is removed.
   provides = the interface it offers (e.g. "OrderAPI"); requires is recomputed from the flows.
8. dataStores: ONE main database; a cache only if a flow reads through it (e.g. a hot search path), a queue only
   for real async work, an object-store only for files, or a separate store for data the user already has. Every
   store is used in a flow; unused caches, queues and workers are removed.
9. dataEntities: the core domain objects with typed attributes; they are data, never participants.
10. interactions: 1 to 3 flows. Exactly one has kind "primary": the main scenario from the user's action to the
   result, through every essential party, in at most about 25 steps; it must not stop at a confirmation when a
   constraint ends later (e.g. at delivery or completion). Others ("supporting", "scheduled") only if
   needed, e.g. a flow that enforces a constraint. List the goal ids each flow delivers in "satisfies".
   The primary flow goes from the user's action to successful completion: all the way to each constraint's end
   event (if the clock stops at hand-over, show the steps up to hand-over and the record being marked complete),
   and saves the deadline in the step where the clock starts (e.g. "save order with deadline" when the clock
   starts at ordering), not later. If the system keeps state, the owning service saves the
   pending record before calling outside parties. A person other than the one who starts the flow acts only after
   something reached them (an assignment, a notification); an outside party answers only after it was contacted.
   Never tell the user something is confirmed before the parties that must accept it have accepted.
   Steps in time order; from/to are declared names, spelled exactly; "message" is a short verb phrase of 2 to 5
   words ("check stock", "assign rider"):
   - async=false is a call that waits; "reply" is the result that comes back, in a few words ("order confirmed,
     ETA"), only if it matters, otherwise "". Replies are drawn automatically: never add a separate step for an
     answer going back.
   - async=true is a message nobody waits for (events, queue messages, notifications, callbacks from an outside
     party); reply "". A callback from an outside party is its own step FROM that party.
   - A call a person waits on (through their app) answers as soon as the request is accepted and saved ("order
     placed", "request received"); it never waits for work that takes minutes. Later progress reaches the person
     as async updates from the owning service to their app at each milestone (e.g. accepted, assigned, picked up,
     completed), so they can follow it.
   - Long-running work by an outside party or another person (preparing, travelling, delivering, settling,
     reviewing) is never a call that waits: send the request, then show each result as its own async callback
     step FROM that party ("picked up", "delivered").
   - Data stores are read and written only by services, workers and gateways, with calls.
   - Causality: everything a step uses must already exist; a check or decision first calls the sources it depends
     on; never report success before it happened; never take money without a way to give it back.
   - When two outside parties must both agree (e.g. a supplier and a deliverer), hold one while asking the other,
     then confirm it, or release it if the other says no.
   - If several users can compete for the same thing (a slot, a seat, a driver, stock), reserve or assign it in
     ONE step that answers "reserved" or "already taken"; never check availability first and write it later.
   - If a step decides using live data (location, stock, availability, price), a flow must show where that data
     comes from (e.g. the driver app sends location updates to the service that matches drivers).
   alternatives: only the 1 or 2 failures that change the business result in the primary flow (e.g. rejected,
   nobody available, payment failed, limit at risk). afterStep = the number of the step after which the paths
   split; it comes AFTER the request whose answer differs and BEFORE that answer (the order is sent, then the
   branch's first step is the rejection instead of the acceptance);
   condition = the failure in a few words ("seller rejects"); mainCondition = the success in a few words ("seller
   accepts"); steps start with the message that reveals the failure, undo what earlier steps committed with
   others (cancel with the party that accepted, release what was held, refund), and end by telling the user;
   outcome = what the user ends up with, at most 8 words (e.g. "booking cancelled, seats released"). A branch
   ends the flow. List alternatives in step order. A "nobody available" or "not found" failure branches right
   after the search or assign call, before anyone accepts.
11. stateMachines: the lifecycle of the most important entity: one start, every state reachable, at least one final state (e.g. delivered, cancelled), and that entity's status attribute takes exactly these states. deployment: runtime nodes; every component and data store is hosted on one.
12. assumptions (top level): leave [] (assumptions belong in requirements).
Never invent a participant that is not declared. Use exactly the same spelling for a name everywhere.
Return only JSON matching the schema.`;

/** The design as JSON for a prompt, without the requirements (shown separately where they matter) and the diagram notes. */
function designJson(spec: DesignSpec): string {
  const { requirements: _req, diagramNotes: _notes, ...design } = spec;
  return JSON.stringify(design, null, 2);
}

function requirementsBlock(req?: Requirements | null): string {
  return req ? `\n\nRequirements (JSON), already decided:\n${JSON.stringify(req, null, 2)}` : "";
}

/** Added to a design request: a short note about each requested diagram, in terms of this design. */
export function diagramNotesPrompt(types: DiagramType[]): string {
  return `\n\nIn diagramNotes write one entry for each of these diagrams, in this order: ${types.join(", ")}. "diagram" is that id.
"text" is 1 or 2 plain sentences, at most 40 words, saying what the diagram shows about this system: name 2 to 4 of its
real parts, spelled exactly as declared, and what passes between them. Describe the system, never UML notation, and
don't start with "This diagram". Good for a component diagram: "Both apps go through RideService, which asks
MatchingService for a driver and stores every ride in RideDatabase."`;
}

export function specUserPrompt(prompt: string): string {
  return `System description:\n"""\n${prompt}\n"""`;
}

export function specFixPrompt(prompt: string, spec: DesignSpec, issues: string[]): string {
  return `${specUserPrompt(prompt)}

Your previous design spec has these problems:
${issues.map((i) => `- ${i}`).join("\n")}

Previous spec:
${designJson(spec)}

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
  return `Original request:\n"""\n${prompt}\n"""\n\nDesign spec (JSON):\n${designJson(spec)}${checklist}`;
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
${designJson(spec)}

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
- Everything the change asks for must be visible in a flow (a new capability gets its steps, a new party is
  declared, used in a flow and added to essentials). A change that is asked for but not modelled is a failure.
- Update "requirements" too (essentials, constraints, assumptions) when the change affects them.
- Stay at the same architecture level: add only what the change needs, keep 5 to 9 components where possible.
- If the change is only about how one diagram is drawn (not about the system itself), return the spec unchanged.`;

export function specUpdatePrompt(history: string, spec: DesignSpec, change: string): string {
  const { diagramNotes: _notes, ...current } = spec;
  return `Original request and earlier changes:
"""
${history}
"""

Current design spec (JSON):
${JSON.stringify(current, null, 2)}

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
${designJson(spec)}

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
  const { requirements, ...rest } = spec;
  spec = rest as DesignSpec;
  return `Request:
"""
${history}
"""${requirementsBlock(requirements)}

Current design spec (JSON):
${designJson(spec)}

This design has these problems:
${issues.map((i) => `- ${i}`).join("\n")}

Fix every problem, changing nothing else. Return JSON with only what changes:
- In each section, list only the items you add or modify. A modified item must be complete (all its fields), using
  the exact same name/id so it replaces the old one. Use [] for sections you don't touch.
- To change a flow, return the WHOLE flow (every step and every alternative), with the fix applied.
- An element no flow uses: either add the steps where it really does its job, or list it in "remove".
- A constraint no flow enforces: in the primary flow, record the deadline where the clock starts, continue the
  steps to the constraint's end event, add an alternative for when it is at risk or broken, and add its id to that
  flow's "satisfies".
- "remove": items to delete, as {"section": "<section>", "name": "<name, entity, node or goal id>"}.
- "essentials": the full corrected list of essential element names, or [] to keep it.
- "assumptions": only new assumptions, or [].
Keep every name spelled exactly as in the current spec.`;
}

// ---- Step 3: architect review of the design ----

export const REVIEW_SYSTEM = `You are a principal software architect reviewing a design before it is drawn as UML component and
sequence diagrams. You did not write it. Be strict and concrete, and only report real problems you can point to in
the JSON. These questions apply to any kind of system; answer them for this one.

1. Requirements: does every functional requirement, constraint and invariant have a flow that truly delivers or
   enforces it (not just a flow listing its id)? Are any of the inferred requirements, invariants or ambiguity
   choices wrong for this kind of system?
2. Every output or decision: which element produces it, from what input, is that input available at that moment,
   and is that element actually capable of producing it (or does it call whoever is)? Flag results that appear
   from nowhere: an assignment with no one assigning, a status or location with no source, a price with no
   pricing, a decision with no data.
3. Every external dependency: what exact responsibility does it have? Has the design merged several independent
   roles into one magical box, or given it a capability it doesn't have? Is our own adapter confused with it? Do
   its results come back the way that party really works (synchronous answer vs later callback)?
4. Every constraint: where does measurement start and end, which phases consume the budget, who monitors it while
   it runs, and what happens when it is at risk and when it is broken? A time promise covered by only one phase,
   or checked only once, is wrong.
5. Every invariant: which step enforces it? For money and irreversible actions: is there a hold/commit/undo path on
   every failure after the commit? For things that must not happen twice: is there an idempotency or uniqueness
   check where retries or concurrency can occur?
6. Every success message or status change: has the thing it reports actually happened by then? What caused each
   state change?
7. Flow mechanics: a queue has a producer and a consumer and nobody waits for a reply through it; data stores are
   only touched by services, workers or gateways; a ui only calls our services; every sender could really send at
   that moment; every alternative ends with a business outcome.
8. Structure: one clear responsibility per component, no duplicates, names say what they are, nothing declared
   that the flows never use, and no over-engineering the requirements don't justify.

severity: "high" = the design is wrong, a requirement/constraint/invariant is not met, or something is impossible;
"medium" = a real gap an architect would send back; "low" = polish. For each issue give "fix": exactly what to add,
change or remove in the spec (names, steps, flows). Do not report style preferences. Return {"issues": []} when the
design is sound.`;

export function reviewUserPrompt(history: string, spec: DesignSpec, change?: string): string {
  const { requirements, ...design } = spec;
  const changeNote = change
    ? `\n\nThe user's latest change request (verify it is fully reflected; if it is not, that is a high issue):\n"""\n${change}\n"""`
    : "";
  return `Request:
"""
${history}
"""${changeNote}${requirementsBlock(requirements)}

Design spec (JSON):
${JSON.stringify(design, null, 2)}

Return JSON {"issues": [{"severity": "high" | "medium" | "low", "problem": "...", "fix": "..."}]}.`;
}

/** A review issue as one line for the fix prompt and the UI. */
export function reviewLine(i: ReviewIssue): string {
  return `${i.problem}${i.fix ? ` Fix: ${i.fix}` : ""}`;
}
