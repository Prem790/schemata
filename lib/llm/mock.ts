import type { DesignSpec } from "@/lib/schemas";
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
  ],
  assumptions: ["Existing controls are kept in a control register database."],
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
    if (req.purpose === "spec") return { data: MOCK_SPEC, tokensIn: 0, tokensOut: 0, ms: 300 };
    const type = req.diagramType ?? "sequence";
    const plantuml =
      DIAGRAMS[type] ?? `@startuml\ntitle ${type} (mock)\n[CircularFetcher] --> [ClauseParser]\n@enduml`;
    return { data: { plantuml }, tokensIn: 0, tokensOut: 0, ms: 300 };
  }
}
