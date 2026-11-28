import { describe, expect, it } from "vitest";
import { checkSpec, consolidateDatabases, ensureExistingSetup } from "@/lib/generation/specCheck";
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

describe("existing setup", () => {
  const PROMPT = "Pull the latest SEBI circulars, extract requirements, and do a gap analysis against our existing compliance setup.";
  const withoutSource = () => {
    const spec = structuredClone(MOCK_SPEC);
    spec.dataStores = spec.dataStores.filter((d) => d.name !== "ControlRegister");
    for (const g of spec.goals) g.coveredBy = g.coveredBy.filter((n) => n !== "ControlRegister");
    for (const i of spec.interactions) i.steps = i.steps.filter((s) => s.from !== "ControlRegister" && s.to !== "ControlRegister");
    for (const c of spec.components) c.requires = c.requires.filter((r) => r !== "ControlRegister");
    for (const d of spec.deployment) d.hosts = d.hosts.filter((h) => h !== "ControlRegister");
    return spec;
  };

  it("needs a source for the existing setup only when the prompt mentions one", () => {
    expect(checkSpec(withoutSource(), PROMPT).join("\n")).toMatch(/existing setup, but no data store/);
    expect(checkSpec(withoutSource(), "Build a todo app with reminders.")).not.toContainEqual(expect.stringMatching(/existing setup/));
  });

  it("adds and wires the store when the LLM leaves it out", () => {
    const { spec, notes } = ensureExistingSetup(withoutSource(), PROMPT);
    expect(notes.length).toBeGreaterThan(0);
    expect(spec.dataStores.map((d) => d.name)).toContain("ExistingControlsStore");
    expect(checkSpec(spec, PROMPT)).toEqual([]);
    expect(requiredElements("component", spec)).toContain("ExistingControlsStore");
  });

  it("leaves a spec that already has the source alone", () => {
    expect(ensureExistingSetup(MOCK_SPEC, PROMPT).notes).toEqual([]);
    expect(checkSpec(MOCK_SPEC, PROMPT)).toEqual([]);
  });

  it("flags a UI that reads the database directly", () => {
    const spec = structuredClone(MOCK_SPEC);
    spec.interactions[0].steps.push({ from: "ComplianceDashboard", to: "ComplianceDB", message: "select *", async: false });
    expect(checkSpec(spec).join("\n")).toMatch(/UI "ComplianceDashboard" talks to "ComplianceDB" directly/);
  });
});

describe("pipeline and databases", () => {
  it("flags processing the scheduler never reaches", () => {
    const spec = structuredClone(MOCK_SPEC);
    for (const i of spec.interactions) i.steps = i.steps.filter((s) => s.to !== "ImpactAssessor");
    spec.interactions.push({ name: "Manual", steps: [{ from: "ComplianceDashboard", to: "ImpactAssessor", message: "run impact", async: false }] });
    expect(checkSpec(spec).join("\n")).toMatch(/Scheduled processing stops early: ImpactAssessor/);
  });

  it("accepts the mock pipeline", () => {
    expect(checkSpec(MOCK_SPEC).join("\n")).not.toMatch(/stops early/);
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
