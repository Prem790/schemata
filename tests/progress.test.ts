import { describe, expect, it } from "vitest";
import { durationText, statusText } from "@/lib/progress";

const card = (type: "sequence" | "component" | "usecase", phase: string) => ({ type, phase });

describe("statusText", () => {
  it("follows the server's progress messages while the design is made", () => {
    const at = (stage?: string) => statusText({ running: true, spec: null, stage });
    expect(at()).toBe("Reading your request");
    expect(at("Checking you're not a bot…")).toBe("Checking you're not a bot");
    expect(at("Designing the architecture…")).toBe("Designing the system");
    expect(at("Updating the design…")).toBe("Updating the design");
    for (const s of ["Checking the design…", "Architect review…", "Fixing 2 design problems (round 1 of 2)…"]) expect(at(s)).toBe("Checking the design");
  });
  it("names the diagrams still being drawn", () => {
    const at = (...cards: ReturnType<typeof card>[]) => statusText({ running: true, spec: {}, cards });
    expect(at(card("sequence", "generating"), card("component", "done"))).toBe("Drawing the sequence diagram");
    expect(at(card("usecase", "waiting"), card("component", "generating"))).toBe("Drawing the use case and component diagrams");
    expect(at(card("sequence", "repairing"), card("component", "failed"))).toBe("Fixing the sequence diagram");
    expect(at(card("sequence", "done"))).toBe("Finishing");
  });
});

it("writes a reply's time in words", () => {
  expect([300, 1000, 19_400, 60_000, 65_000, 122_000].map(durationText)).toEqual(["1 second", "1 second", "19 seconds", "1 minute", "1 minute 5 seconds", "2 minutes 2 seconds"]);
});
