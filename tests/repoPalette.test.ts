// The diagram's paper colours stay readable in both themes (WCAG: 4.5:1 for text, 3:1 for lines and borders that carry
// meaning), and the page's CSS variables match the hex values used for files.
import { describe, expect, it } from "vitest";
import type { Layer } from "@/lib/repo/graph";
import { SHEET, TONES, type Theme, paperCss, paperVar } from "@/lib/repo/palette";

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const LAYERS: Layer[] = ["actor", "entry", "core", "engine", "data", "external"];

describe("diagram palette", () => {
  for (const theme of ["light", "dark"] as Theme[]) {
    it(`keeps text readable in ${theme}`, () => {
      const s = SHEET[theme];
      expect(contrast(s.label, s.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.line, s.bg)).toBeGreaterThanOrEqual(3);
      for (const layer of LAYERS) {
        const t = TONES[theme][layer];
        expect(contrast(s.text, t.box), `${layer} label`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(s.sub, t.box), `${layer} file name`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.title, t.area), `${layer} group title and file badge`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t.title, t.box), `${layer} kind icon`).toBeGreaterThanOrEqual(3);
        expect(contrast(s.label, t.area), `${layer} arrow label on its area`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(s.line, t.area), `${layer} arrow on its area`).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it("defines every CSS variable the renderers use, light by default and dark under .dark", () => {
    const css = paperCss();
    expect(css).toMatch(/^\.repo-paper\{/);
    expect(css).toContain(".dark .repo-paper{");
    for (const layer of LAYERS) expect(css).toContain(`--rp-${layer}-box-border:${TONES.light[layer].boxBorder}`);
    expect(paperVar("core", "boxBorder")).toBe("var(--rp-core-box-border)");
    expect(paperVar("lineStrong")).toBe("var(--rp-line-strong)");
  });
});
