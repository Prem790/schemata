import type { DesignSpec, Requirements } from "@/lib/schemas";
import type { JsonRequest, JsonResponse, LlmProvider } from "./provider";

/**
 * Canned responses so the whole pipeline (streaming, rendering, checks, repair, UI) can be tried
 * without an API key. Set LLM_PROVIDER=mock.
 */
export const MOCK_SPEC: DesignSpec = {
  title: "SEBI Circular Compliance Monitor",
  summary:
    "Pulls new SEBI circulars on a schedule, parses them into clauses, extracts new requirements with an LLM, compares them with the organisation's existing control register, and reports IT and operational impact to the compliance team.",
  goals: [
    { id: "G0", description: "Pull and parse the latest SEBI circulars", coveredBy: ["IngestionScheduler", "CircularFetcher", "ClauseParser"] },
    { id: "G1", description: "Extract new compliance requirements", coveredBy: ["RequirementExtractor", "LLMService"] },
    { id: "G2", description: "Gap analysis against the existing compliance setup", coveredBy: ["GapAnalyzer", "ControlRegister"] },
    { id: "G3", description: "IT and operational impact assessment", coveredBy: ["ImpactAssessor", "ComplianceDashboard"] },
  ],
  actors: [{ name: "ComplianceOfficer", description: "Reviews requirements, gaps and impact" }],
  externalSystems: [
    { name: "SEBIWebsite", description: "Publishes circulars" },
    { name: "LLMService", description: "Language model used for extraction and assessment" },
  ],
  components: [
    { name: "IngestionScheduler", kind: "scheduler", responsibility: "Triggers a fetch every hour", provides: [], requires: ["FetchAPI"] },
    { name: "CircularFetcher", kind: "worker", responsibility: "Downloads new circulars", provides: ["FetchAPI"], requires: ["SEBIWebsite", "ComplianceDB"] },
    { name: "ClauseParser", kind: "service", responsibility: "Splits a circular into a clause table", provides: ["ParseAPI"], requires: ["ComplianceDB"] },
    { name: "RequirementExtractor", kind: "service", responsibility: "Extracts requirements from clauses", provides: ["ExtractAPI"], requires: ["LLMService"] },
    { name: "GapAnalyzer", kind: "service", responsibility: "Compares requirements with existing controls", provides: ["GapAPI"], requires: ["ControlRegister"] },
    { name: "ImpactAssessor", kind: "service", responsibility: "Estimates IT and operational impact", provides: ["ImpactAPI"], requires: ["LLMService"] },
    { name: "ComplianceDashboard", kind: "ui", responsibility: "Shows requirements, gaps and impact", provides: [], requires: ["ImpactAPI"] },
  ],
  dataStores: [
    { name: "ComplianceDB", kind: "database", holds: ["Circular", "Clause", "Requirement", "Gap"] },
    { name: "ControlRegister", kind: "database", holds: ["Control"] },
  ],
  dataEntities: [
    { name: "Circular", attributes: ["id: UUID", "title: String", "publishedAt: Date"], relations: [{ target: "Clause", kind: "has-many", label: "contains" }] },
    { name: "Clause", attributes: ["id: UUID", "text: String"], relations: [{ target: "Requirement", kind: "has-many", label: "yields" }] },
    { name: "Requirement", attributes: ["id: UUID", "description: String", "deadline: Date"], relations: [] },
    { name: "Control", attributes: ["id: UUID", "name: String", "owner: String"], relations: [] },
    { name: "Gap", attributes: ["id: UUID", "severity: String"], relations: [{ target: "Requirement", kind: "references", label: "for" }, { target: "Control", kind: "references", label: "against" }] },
  ],
  interactions: [
    {
      name: "Process a new circular",
      satisfies: ["G0", "G1", "G2", "G3"],
      steps: [
        { from: "IngestionScheduler", to: "CircularFetcher", message: "fetchLatest()", async: true },
        { from: "CircularFetcher", to: "SEBIWebsite", message: "GET circulars", async: false },
        { from: "CircularFetcher", to: "ClauseParser", message: "parse(circular)", async: false },
        { from: "ClauseParser", to: "ComplianceDB", message: "save clauses", async: false },
        { from: "ClauseParser", to: "RequirementExtractor", message: "extract(clauses)", async: false },
        { from: "RequirementExtractor", to: "LLMService", message: "extract requirements", async: false },
        { from: "RequirementExtractor", to: "GapAnalyzer", message: "analyze(requirements)", async: false },
        { from: "GapAnalyzer", to: "ControlRegister", message: "load controls", async: false },
        { from: "GapAnalyzer", to: "ImpactAssessor", message: "assess(gaps)", async: false },
        { from: "ImpactAssessor", to: "ComplianceDB", message: "save impact report", async: false },
        { from: "ComplianceOfficer", to: "ComplianceDashboard", message: "view report", async: false },
      ],
      alternatives: [
        {
          afterStep: 2,
          mainCondition: "new circulars found",
          condition: "no new circulars",
          steps: [{ from: "CircularFetcher", to: "ComplianceDB", message: "log empty run", async: false }],
          outcome: "nothing new to review",
        },
      ],
    },
  ],
  stateMachines: [
    {
      entity: "Circular",
      states: ["Fetched", "Parsed", "Analyzed", "Reviewed"],
      transitions: [
        { from: "Fetched", to: "Parsed", event: "clauses extracted" },
        { from: "Parsed", to: "Analyzed", event: "gaps computed" },
        { from: "Analyzed", to: "Reviewed", event: "officer signs off" },
      ],
    },
  ],
  deployment: [
    { node: "WebApp", kind: "container", hosts: ["ComplianceDashboard"] },
    { node: "WorkerCluster", kind: "container", hosts: ["IngestionScheduler", "CircularFetcher", "ClauseParser", "RequirementExtractor", "GapAnalyzer", "ImpactAssessor"] },
    { node: "DatabaseServer", kind: "managed PostgreSQL", hosts: ["ComplianceDB", "ControlRegister"] },
  ],
  assumptions: ["Existing controls are kept in a control register database."],
};

export const MOCK_REQUIREMENTS: Requirements = {
  domain: "Regulatory compliance monitoring (SEBI circulars)",
  systemRole: "An internal compliance tool; SEBI's website and the LLM are outside it.",
  essentials: ["ComplianceOfficer", "SEBIWebsite", "CircularFetcher", "GapAnalyzer", "ComplianceDB", "ControlRegister"],
  functional: MOCK_SPEC.goals.map((g) => ({ id: g.id, description: g.description, source: "explicit" as const, priority: "must" as const })),
  constraints: [],
  invariants: [],
  ambiguities: [
    { question: "How are new circulars found?", options: ["Scheduled pull", "Push feed"], choice: "Hourly scheduled pull", reason: "No push feed is assumed", impact: "medium" },
  ],
  assumptions: [],
  domainRules: [],
  outOfScope: ["Filing responses to SEBI"],
};

const DIAGRAMS: Record<string, string> = {
  profile: `@startuml
title SEBI Circular Compliance Monitor - UML Profile
package "ComplianceProfile" <<profile>> {
  class "Component" as MComponent <<metaclass>>
  class "Class" as MClass <<metaclass>>
  class "UI" as UI <<stereotype>> {
    +audience: String
  }
  class "Worker" as Worker <<stereotype>> {
    +trigger: String
    +retries: Integer
  }
  class "Scheduler" as Scheduler <<stereotype>> {
    +cron: String
  }
  class "External" as External <<stereotype>> {
    +provider: String
    +protocol: String
  }
}
MComponent <|-- UI : <<extension>>
MComponent <|-- Worker : <<extension>>
MComponent <|-- Scheduler : <<extension>>
MClass <|-- External : <<extension>>
@enduml`,
  sequence: `@startuml
title SEBI Circular Compliance Monitor - process a new circular
actor ComplianceOfficer
control IngestionScheduler
control CircularFetcher
participant "SEBIWebsite" <<external>> as SEBIWebsite
control ClauseParser
control RequirementExtractor
participant "LLMService" <<external>> as LLMService
control GapAnalyzer
control ImpactAssessor
database ComplianceDB
database ControlRegister
boundary ComplianceDashboard
IngestionScheduler ->> CircularFetcher : fetchLatest()
CircularFetcher -> SEBIWebsite : GET circulars
CircularFetcher -> ClauseParser : parse(circular)
ClauseParser -> ComplianceDB : save clauses
ClauseParser -> RequirementExtractor : extract(clauses)
RequirementExtractor -> LLMService : extract requirements
RequirementExtractor -> GapAnalyzer : analyze(requirements)
GapAnalyzer -> ControlRegister : load controls
GapAnalyzer -> ImpactAssessor : assess(gaps)
ImpactAssessor -> ComplianceDB : save impact report
ComplianceOfficer -> ComplianceDashboard : view report
@enduml`,
  component: `@startuml
title SEBI Circular Compliance Monitor
left to right direction
actor ComplianceOfficer
package "Compliance Monitor" {
  [IngestionScheduler] <<scheduler>>
  [CircularFetcher] <<worker>>
  [ClauseParser]
  [RequirementExtractor]
  [GapAnalyzer]
  [ImpactAssessor]
  [ComplianceDashboard] <<ui>>
}
cloud "SEBIWebsite" as sebi
cloud "LLMService" as llm
database "ComplianceDB" as cdb
database "ControlRegister" as reg
IngestionScheduler --> CircularFetcher
CircularFetcher --> sebi
CircularFetcher --> ClauseParser
ClauseParser --> cdb
ClauseParser --> RequirementExtractor
RequirementExtractor --> llm
RequirementExtractor --> GapAnalyzer
GapAnalyzer --> reg
GapAnalyzer --> ImpactAssessor
ImpactAssessor --> cdb
ComplianceOfficer --> ComplianceDashboard
@enduml`,
};

export class MockProvider implements LlmProvider {
  readonly name = "mock";
  readonly model = "mock-model";

  async generateJson(req: JsonRequest): Promise<JsonResponse> {
    await new Promise((r) => setTimeout(r, 200 + Math.floor(Math.random() * 300)));
    if (req.purpose === "route") {
      // Pick the design whose title shares a word with the message; otherwise the most recent one.
      const lines = [...req.user.matchAll(/^(\d+)\. (.+?) \(latest v(\d+)\)/gm)].map((m) => ({ n: +m[1], title: m[2], v: +m[3] }));
      const message = (/New message:\s*"""\s*([\s\S]*?)\s*"""/.exec(req.user)?.[1] ?? "").toLowerCase();
      const hit = lines.find((l) => l.title.toLowerCase().split(/\W+/).some((w) => w.length > 3 && message.includes(w)));
      const latest = lines.sort((a, b) => b.v - a.v)[0];
      return { data: { design: (hit ?? latest)?.n ?? 0 }, tokensIn: 0, tokensOut: 0, ms: 100 };
    }
    if (req.purpose === "intent") {
      // Messages that start like a question about the design are answered; everything else is a change.
      const message = (/New message:\s*"""\s*([\s\S]*?)\s*"""/.exec(req.user)?.[1] ?? "").trim();
      const question = /^(explain|what|why|how|could you explain|can you explain)\b/i.test(message) && !/\b(add|remove|change|redraw)\b/i.test(message);
      return {
        data: question ? { kind: "question", answer: `(mock) This answers: ${message.slice(0, 80)}` } : { kind: "change", answer: "" },
        tokensIn: 0,
        tokensOut: 0,
        ms: 100,
      };
    }
    if (req.purpose === "repo_analysis") {
      // A plausible map built from the file tree in the prompt: one part per top-level folder, plus a database.
      const tree = /```tree\n([\s\S]*?)\n```/.exec(req.user)?.[1] ?? "";
      const top = [...new Set(tree.split("\n").map((l) => l.trim().split(/\s+/)[0]).filter((l) => /^[^/]+\/$/.test(l)).map((l) => l.slice(0, -1)))].slice(0, 6);
      const files = tree.split("\n").map((l) => l.trim()).filter((l) => l && !l.includes("/") && !l.includes(" ")).slice(0, 2);
      const paths = [...top, ...files].slice(0, 6);
      const parts = paths.map((p, i) => ({ id: `part${i}`, label: p, group: i % 2 ? "core" : "app", kind: "code", description: `Everything in ${p}.`, paths: [p] }));
      parts.push({ id: "db", label: "Database", group: "outside", kind: "external", description: "Where data is kept.", paths: [] });
      return {
        data: {
          summary: "(mock) A project mapped from its file tree.",
          howItWorks: ["(mock) The app calls the core code, which stores data in the database."],
          groups: [
            { id: "app", label: "App", kind: "frontend" },
            { id: "core", label: "Core", kind: "backend" },
            { id: "outside", label: "Outside services", kind: "external" },
          ],
          parts,
          edges: parts.slice(1).map((p, i) => ({ from: parts[i].id, to: p.id, label: "uses" })),
        },
        tokensIn: 1000,
        tokensOut: 200,
        ms: 300,
      };
    }
    if (req.purpose === "review") {
      return { data: { issues: [] }, tokensIn: 0, tokensOut: 0, ms: 100 };
    }
    if (req.purpose === "spec") {
      // A fix request as a patch: the mock changes nothing (a real model returns the corrections).
      if (req.user.includes("Return JSON with only what changes")) {
        const empty = { goals: [], actors: [], externalSystems: [], components: [], dataStores: [], dataEntities: [], interactions: [], stateMachines: [], deployment: [], assumptions: [], remove: [] };
        return { data: empty, tokensIn: 0, tokensOut: 0, ms: 200 };
      }
      // A fix request returns the spec it was given (a real model would correct it; the mock keeps it).
      const previous = /Previous spec:\n([\s\S]*?)\n\nReturn the corrected/.exec(req.user)?.[1];
      if (previous) return { data: JSON.parse(previous), tokensIn: 0, tokensOut: 0, ms: 300 };
      // An update request (case 2) adds the change as a new goal, so the mock shows "what changed".
      const change = /Requested change:\s*"""\s*([\s\S]*?)\s*"""/.exec(req.user)?.[1];
      if (change) {
        // Start from the current design in the prompt, like a real model editing it.
        const current = /Current design spec \(JSON\):\n([\s\S]*?)\n\nRequested change/.exec(req.user)?.[1];
        const spec: DesignSpec = current ? JSON.parse(current) : structuredClone(MOCK_SPEC);
        spec.goals.push({ id: `G${spec.goals.length + 1}`, description: change.slice(0, 120), coveredBy: ["ComplianceDashboard"] });
        return { data: { relation: "update", spec }, tokensIn: 0, tokensOut: 0, ms: 300 };
      }
      return { data: { ...MOCK_SPEC, requirements: MOCK_REQUIREMENTS }, tokensIn: 0, tokensOut: 0, ms: 300 };
    }
    const type = req.diagramType ?? "sequence";
    const plantuml =
      DIAGRAMS[type] ?? `@startuml\ntitle ${type} (mock)\n[CircularFetcher] --> [ClauseParser]\n@enduml`;
    return { data: { plantuml, explanation: `(mock) What this ${type} diagram shows and how to read it.` }, tokensIn: 0, tokensOut: 0, ms: 300 };
  }
}
