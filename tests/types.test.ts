import { describe, expect, it } from "vitest";
import { normalizeDiagramTypes } from "@/lib/uml/types";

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
