import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Components take their colours from the design tokens (DESIGN.md), so both themes stay in step. */
const FIXED =
  /\b(?:bg|text|border|from|to|via|ring|fill|stroke|divide|outline|decoration)-(?:zinc|gray|slate|neutral|stone|red|orange|amber|yellow|green|emerald|teal|sky|blue|indigo|violet|purple|pink|rose)-\d{2,3}\b/g;

const files = ["app", "components"].flatMap((dir) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((f) => `${dir}/${f.replace(/\\/g, "/")}`)
    .filter((f) => /\.(tsx|css)$/.test(f)),
);
const fixedIn = (f: string) => readFileSync(f, "utf8").match(FIXED) ?? [];

describe("fixed colours", () => {
  it("are not used where the design tokens should be", () => {
    const found = files.flatMap((f) => fixedIn(f).map((c) => `${f}: ${c}`));
    expect(found).toEqual([]);
  });
});
