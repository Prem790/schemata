import { it, expect } from "vitest";
import { PLANTUML_GUIDE } from "@/lib/uml/types";
import { lintComponentDiagram } from "@/lib/uml/componentLint";
it("guide example is clean", () => {
  const ex = PLANTUML_GUIDE.component.slice(PLANTUML_GUIDE.component.indexOf("@startuml"));
  expect(lintComponentDiagram(ex)).toEqual([]);
});
