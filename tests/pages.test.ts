import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { svgSize } from "@/lib/uml/svgSize";

vi.mock("@/components/SiteHeader", () => ({ SiteHeader: () => null }));
vi.mock("@/components/landing/SiteNav", () => ({ SiteFooter: () => null }));

// The test build compiles JSX to React.createElement.
vi.stubGlobal("React", React);

describe("legal pages", () => {
  it.each(["privacy", "terms"])("%s: every entry in the contents leads to its own section", async (name) => {
    const { default: Page } = await import(`@/app/${name}/page.tsx`);
    const html = renderToStaticMarkup(createElement(Page));
    const ids = [...html.matchAll(/<section id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(8);
    expect(new Set(ids).size).toBe(ids.length);
    // The list is there twice: beside the text on wide screens, and folded above it on small ones.
    expect([...html.matchAll(/<a href="#([^"]+)"/g)].map((m) => m[1])).toEqual([...ids, ...ids]);
  });
});

describe("svgSize", () => {
  it("reads PlantUML's own size, with or without px, and falls back to the viewBox", () => {
    expect(svgSize('<?xml version="1.0"?><svg xmlns="x" height="699px" style="a" width="819px" viewBox="0 0 819 699">')).toEqual({ width: 819, height: 699 });
    expect(svgSize('<svg width="356" height="569.6">')).toEqual({ width: 356, height: 570 });
    expect(svgSize('<svg viewBox="0 0 40 20" stroke-width="3">')).toEqual({ width: 40, height: 20 });
  });
  it("says nothing rather than something wrong", () => {
    expect(svgSize(null)).toBeNull();
    expect(svgSize('<svg width="100%" height="100%">')).toBeNull();
    expect(svgSize("<p>")).toBeNull();
  });
});
