import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The palette in app/globals.css: both themes set the same colours, and text stays readable (WCAG AA). */
const css = readFileSync("app/globals.css", "utf8");

function tokens(selector: string): Record<string, string> {
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string): number {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const light = tokens(":root");
const dark = tokens(".dark");
const surfaces = ["background", "card", "popover", "muted"];

describe("design tokens", () => {
  it("draws a border without a colour softly, and fields and buttons with the stronger edge", () => {
    const base = css.slice(css.indexOf("@layer base"), css.indexOf("body {"));
    expect(base).toMatch(/\*,[\s\S]*?border-color: var\(--border\)/);
    expect(base).toMatch(/input,\s*select,\s*textarea,\s*button \{\s*border-color: var\(--input\)/);
  });

  it("sets every colour in both themes", () => {
    expect(Object.keys(light).length).toBeGreaterThan(20);
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  it("has no interface text under 12 px", () => {
    const files = ["app", "components"].flatMap((dir) =>
      readdirSync(dir, { recursive: true, encoding: "utf8" }).map((f) => `${dir}/${f.replace(/\\/g, "/")}`),
    );
    // Labels drawn on the map scale with it, so they are the one exception.
    const small = files
      .filter((f) => /\.(tsx|css)$/.test(f) && f !== "components/repo/RepoCanvas.tsx")
      .flatMap((f) =>
        [...readFileSync(f, "utf8").matchAll(/text-\[([\d.]+)px\]|font-size:\s*([\d.]+)px/g)]
          .filter((m) => Number(m[1] ?? m[2]) > 0 && Number(m[1] ?? m[2]) < 12)
          .map((m) => `${f}: ${m[0]}`),
      );
    expect(small).toEqual([]);
  });

  describe.each([["light", light], ["dark", dark]] as const)("%s", (_, t) => {
    it.each(["foreground", "muted-foreground", "link", "destructive", "success", "warning"])("%s is readable on every surface", (name) => {
      for (const s of surfaces) expect(contrast(t[name], t[s]), `${name} on ${s}`).toBeGreaterThanOrEqual(4.5);
    });

    it.each(["card", "popover", "primary", "secondary", "accent", "destructive", "selection"])("text on %s is readable", (name) => {
      expect(contrast(t[`${name}-foreground`], t[name])).toBeGreaterThanOrEqual(4.5);
    });

    it.each(["input", "ring", "scrollbar"])("%s stands out from every surface", (name) => {
      for (const s of surfaces) expect(contrast(t[name], t[s]), `${name} on ${s}`).toBeGreaterThanOrEqual(3);
    });
  });
});
