import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanPlantUml, fixKnownSyntax, precheck } from "@/lib/uml/precheck";

describe("cleanPlantUml", () => {
  it("strips markdown fences and surrounding text", () => {
    const raw = "Here you go:\n```plantuml\n@startuml\nA -> B : hi\n@enduml\n```";
    expect(cleanPlantUml(raw)).toBe("@startuml\nA -> B : hi\n@enduml");
  });
});

describe("precheck", () => {
  it("requires @startuml and @enduml", () => {
    expect(precheck("A -> B", "sequence")).toMatch(/@startuml/);
  });
  it("rejects a sequence diagram without messages", () => {
    expect(precheck("@startuml\nparticipant A\nparticipant B\n@enduml", "sequence")).toMatch(/message arrow/);
  });
  it("accepts a valid sequence diagram", () => {
    expect(precheck("@startuml\nactor User\nUser -> API : request\n@enduml", "sequence")).toBeNull();
  });
});

describe("fixKnownSyntax", () => {
  it("moves a sequence participant's stereotype after its alias", () => {
    const raw = readFileSync("tests/fixtures/sebi-sequence-failed.puml", "utf8");
    const fixed = fixKnownSyntax(raw, "sequence");
    expect(fixed).toContain('participant "SebiPortal" as SebiPortal <<external>>');
    expect(fixed).not.toMatch(/<<external>>\s+as/);
    expect(fixKnownSyntax('  actor "A" <<x>> as a', "sequence")).toBe('  actor "A" as a <<x>>');
  });
  it("leaves other diagram types and correct lines alone", () => {
    expect(fixKnownSyntax('[X] <<ui>> as x', "component")).toBe('[X] <<ui>> as x');
    expect(fixKnownSyntax('participant "P" as p <<external>>', "sequence")).toBe('participant "P" as p <<external>>');
  });
});

describe("timing diagram fixes", () => {
  it("moves a state onto its own line after the time point and quotes states with spaces", async () => {
    const { fixKnownSyntax } = await import("@/lib/uml/precheck");
    const code = ['robust "Feed" as R1', "@0 R1 is Streaming live market data", "@100", "R1 is Idle", 'R1 is "Already quoted"', "@startuml"].join("\n");
    expect(fixKnownSyntax(code, "timing").split("\n")).toEqual([
      'robust "Feed" as R1',
      "@0",
      'R1 is "Streaming live market data"',
      "@100",
      "R1 is Idle",
      'R1 is "Already quoted"',
      "@startuml",
    ]);
  });
});
