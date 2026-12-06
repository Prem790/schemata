import { describe, expect, it } from "vitest";
import { checkSpec, consolidateDatabases } from "@/lib/generation/specCheck";
import { MOCK_SPEC } from "@/lib/llm/mock";
import { findMissing, requiredElements } from "@/lib/uml/coverage";

describe("checkSpec", () => {
  it("accepts a consistent spec", () => {
    expect(checkSpec(MOCK_SPEC)).toEqual([]);
  });

  it("flags uncovered goals, unknown names and unconnected components", () => {
    const spec = structuredClone(MOCK_SPEC);
    spec.goals[2].coveredBy = [];
    spec.interactions[0].steps.push({ from: "Ghost", to: "GapAnalyzer", message: "x", async: false });
    spec.components.push({ name: "Orphan", kind: "service", responsibility: "nothing", provides: [], requires: [] });
    const issues = checkSpec(spec).join("\n");
    expect(issues).toContain("Goal G2");
    expect(issues).toContain('unknown participant "Ghost"');
    expect(issues).toContain('Component "Orphan" never appears');
  });
});

describe("coverage", () => {
  it("requires components, external systems and data stores in a component diagram", () => {
    const req = requiredElements("component", MOCK_SPEC);
    expect(req).toEqual(expect.arrayContaining(["GapAnalyzer", "SEBIWebsite", "ControlRegister"]));
  });

  it("matches names ignoring case, spaces and quotes", () => {
    const code = '@startuml\ncloud "SEBI Website" as s\n[gap analyzer]\n@enduml';
    expect(findMissing(code, ["SEBIWebsite", "GapAnalyzer", "ControlRegister"])).toEqual(["ControlRegister"]);
  });
});

describe("checkSpec roles", () => {
  it("flags a scheduler that fetches from an external system itself", () => {
    const spec = structuredClone(MOCK_SPEC);
    spec.interactions[0].steps.unshift({ from: "IngestionScheduler", to: "SEBIWebsite", message: "poll", async: false });
    expect(checkSpec(spec).join("\n")).toContain('Scheduler "IngestionScheduler" talks to "SEBIWebsite"');
  });
});

describe("UI access", () => {
  it("flags a UI that reads the database directly", () => {
    const spec = structuredClone(MOCK_SPEC);
    spec.interactions[0].steps.push({ from: "ComplianceDashboard", to: "ComplianceDB", message: "select *", async: false });
    expect(checkSpec(spec).join("\n")).toMatch(/UI "ComplianceDashboard" talks to "ComplianceDB" directly/);
  });
});

describe("pipeline and databases", () => {
  it("keeps a database the flows only read (someone else's data) separate", () => {
    // ControlRegister is only read ("load controls"), so it is not merged into the system's own database.
    const spec = structuredClone(MOCK_SPEC);
    spec.dataStores.push({ name: "GapStore", kind: "database", holds: [] });
    spec.interactions[0].steps.push({ from: "GapAnalyzer", to: "GapStore", message: "save gaps", async: false });
    expect(consolidateDatabases(spec).spec.dataStores.map((d) => d.name)).toContain("ControlRegister");
  });

  it("merges per-step databases into one and keeps the spec consistent", () => {
    const spec = structuredClone(MOCK_SPEC);
    spec.dataStores.push({ name: "GapStore", kind: "database", holds: [] });
    spec.interactions[0].steps.push({ from: "GapAnalyzer", to: "GapStore", message: "save gaps", async: false });
    const { spec: out, notes } = consolidateDatabases(spec);
    expect(notes[0]).toMatch(/Merged 2 databases/);
    expect(out.dataStores.filter((d) => d.kind === "database" && d.name !== "ControlRegister")).toHaveLength(1);
    expect(checkSpec(out)).toEqual([]);
  });
});
