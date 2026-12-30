import { describe, expect, it } from "vitest";
import { fitScale, openScale, packRows, svgSize } from "@/lib/diagramSheet";

describe("a diagram in its card", () => {
  it("reads the drawing's size from the SVG", () => {
    expect(svgSize('<?xml version="1.0"?><svg xmlns="x" height="300px" style="width:900px;" viewBox="0 0 900 300" width="900px"><g/></svg>')).toEqual({ w: 900, h: 300 });
    expect(svgSize('<svg viewBox="0 0 120.5 80"></svg>')).toEqual({ w: 120.5, h: 80 });
    expect(svgSize("<svg></svg>")).toBeNull();
  });
  it("opens a wide drawing at a readable size, and fits all of it on request", () => {
    const wide = { w: 2400, h: 600 };
    expect(openScale(wide, 1000)).toBe(0.85);
    expect(fitScale(wide, { w: 1000, h: 640 })).toBeCloseTo(968 / 2400);
    // Small drawings are never blown up; one that nearly fits is shrunk to the card.
    expect(openScale({ w: 300, h: 200 }, 1000)).toBe(1);
    expect(openScale({ w: 1050, h: 200 }, 1000)).toBeCloseTo(968 / 1050);
  });
  it("puts two cards side by side only when both can be read", () => {
    expect(packRows([330, 640], 1088)).toEqual([[0, 1]]);
    expect(packRows([330, 1200], 1088)).toEqual([[0], [1]]);
    expect(packRows([330, 640, 300], 1088)).toEqual([[0, 1], [2]]);
    expect(packRows([330, 640], 700)).toEqual([[0], [1]]);
    expect(packRows([330, null], 1088)).toEqual([[0], [1]]);
  });
});
