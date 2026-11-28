import { describe, expect, it } from "vitest";
import { DIAGRAM_TYPES, PLANTUML_GUIDE, normalizeDiagramTypes } from "@/lib/uml/types";
import { precheck } from "@/lib/uml/precheck";
import { requiredElements } from "@/lib/uml/coverage";
import { MOCK_SPEC } from "@/lib/llm/mock";

describe("normalizeDiagramTypes", () => {
  it("maps the assignment's 'sequential' to 'sequence'", () => {
    expect(normalizeDiagramTypes(["sequential", "component"])).toEqual({ ok: true, types: ["sequence", "component"] });
  });

  it("accepts spacing, case and '-diagram' suffix variations and removes duplicates", () => {
    expect(normalizeDiagramTypes(["Use Case", "use_case", "State Machine", "Class diagram", "flowchart"])).toEqual({
      ok: true,
      types: ["usecase", "state", "class", "activity"],
    });
  });

  it("reports unknown types", () => {
    expect(normalizeDiagramTypes(["sequence", "pie-chart"])).toEqual({ ok: false, unknown: ["pie-chart"] });
  });
});

describe("profile diagram", () => {
  it("is the 14th type and accepts common spellings", () => {
    expect(DIAGRAM_TYPES).toHaveLength(14);
    expect(normalizeDiagramTypes(["profile", "UML Profile", "profile diagram"])).toEqual({ ok: true, types: ["profile"] });
  });

  it("has a guide example that passes the precheck", () => {
    const ex = PLANTUML_GUIDE.profile.slice(PLANTUML_GUIDE.profile.indexOf("@startuml"));
    expect(precheck(ex, "profile")).toBeNull();
    expect(precheck("@startuml\nclass A\nclass B\nA --> B\n@enduml", "profile")).toMatch(/metaclass/);
  });

  it("requires the stereotypes the design uses", () => {
    expect(requiredElements("profile", MOCK_SPEC)).toEqual(expect.arrayContaining(["UI", "Worker", "Scheduler", "External"]));
  });
});
