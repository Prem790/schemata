import { describe, expect, it } from "vitest";
import { progressStep } from "@/lib/progress";

describe("progressStep", () => {
  it("starts at Understanding, including the guest bot check", () => {
    expect(progressStep({ running: true, spec: null })).toBe(0);
    expect(progressStep({ running: true, spec: null, stage: "Checking you're not a bot…" })).toBe(0);
  });
  it("follows the server's progress messages", () => {
    expect(progressStep({ running: true, spec: null, stage: "Designing the architecture…" })).toBe(1);
    expect(progressStep({ running: true, spec: null, stage: "Updating the design…" })).toBe(1);
    expect(progressStep({ running: true, spec: null, stage: "Checking the design…" })).toBe(2);
    expect(progressStep({ running: true, spec: null, stage: "Architect review…" })).toBe(2);
    expect(progressStep({ running: true, spec: null, stage: "Fixing 2 design problems (round 1 of 2)…" })).toBe(2);
  });
  it("is Drawing once the design is back, and done when the run ends", () => {
    expect(progressStep({ running: true, spec: {}, stage: "Checking the design…" })).toBe(3);
    expect(progressStep({ running: false, spec: {} })).toBe(4);
  });
});
