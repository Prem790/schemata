import { describe, expect, it } from "vitest";
import { MOCK_SPEC } from "@/lib/llm/mock";
import { diagramNotesPrompt, specUpdatePrompt } from "@/lib/llm/prompts";
import { DesignSpec, DesignSpecJsonSchema } from "@/lib/schemas";
import { aboutDiagram, noteFor } from "@/lib/uml/about";
import { DIAGRAM_TYPES } from "@/lib/uml/types";

const withNote = (text: string, diagram = "component") => ({ ...MOCK_SPEC, diagramNotes: [{ diagram, text }] });

describe("About this diagram", () => {
  const good = "CircularFetcher reads SEBIWebsite and hands each circular to ClauseParser, which stores it in ComplianceDB.";
  it("uses the note the design call wrote", () => {
    expect(aboutDiagram("component", withNote(good))).toBe(good);
    expect(noteFor("composite-structure", withNote(good, "Composite structure"))).toBe(good);
    expect(noteFor("sequence", withNote(good))).toBeNull();
  });
  it("drops a note that names a part the design doesn't have, or that says nothing about it", () => {
    expect(noteFor("component", withNote("CircularFetcher sends every circular to PaymentService for processing."))).toBeNull();
    expect(noteFor("component", withNote("This shows how the boxes are connected to each other."))).toBeNull();
    expect(noteFor("component", withNote("ClauseParser."))).toBeNull();
  });
  it("otherwise writes one from the design, naming its own parts", () => {
    const names = [...MOCK_SPEC.components, ...MOCK_SPEC.dataStores, ...MOCK_SPEC.actors, ...MOCK_SPEC.externalSystems, ...MOCK_SPEC.dataEntities, ...MOCK_SPEC.interactions].map((x) => x.name);
    for (const type of DIAGRAM_TYPES) {
      const text = aboutDiagram(type, MOCK_SPEC);
      expect(text, type).toMatch(/^\S.*\.$/);
      expect(text, type).not.toMatch(/undefined|This \w+ diagram|\.\./);
      if (type !== "profile") expect(names.some((n) => text.includes(n)), `${type}: ${text}`).toBe(true);
    }
    expect(aboutDiagram("sequence", MOCK_SPEC)).toBe(
      "“Process a new circular” starts with IngestionScheduler: fetchLatest(). It ends with ComplianceOfficer: view report. If no new circulars: nothing new to review.",
    );
  });
  it("is asked for in the design call, and never sent back as part of an old design", () => {
    expect(JSON.stringify(DesignSpecJsonSchema)).toContain("diagramNotes");
    expect(diagramNotesPrompt(["component", "state"])).toContain("component, state");
    expect(specUpdatePrompt("history", withNote(good), "change")).not.toContain("diagramNotes");
  });
  it("still reads designs saved before notes existed, or with a broken one", () => {
    expect(DesignSpec.parse(MOCK_SPEC).diagramNotes).toBeUndefined();
    expect(DesignSpec.parse({ ...MOCK_SPEC, diagramNotes: "nope" }).diagramNotes).toBeUndefined();
  });
});
