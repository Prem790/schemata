import type { Layer } from "./graph";

/**
 * The repository diagram's own look ("paper"), the same in every renderer: a cool near-white sheet with a faint
 * grid, pastel group areas, near-white boxes and quiet grey arrows, plus a deep, muted version for dark mode. It
 * doesn't follow the app's card colours, so the diagram reads the same everywhere.
 *
 * The canvas and the server SVG use these as CSS variables (paperCss), so they switch with the theme without
 * JavaScript; the downloaded SVG and the preview image use the hex values directly.
 */

export type Theme = "light" | "dark";
export type Tone = { area: string; border: string; title: string; box: string; boxBorder: string };
export type Sheet = { bg: string; dot: string; line: string; lineStrong: string; text: string; sub: string; label: string; shadow: string };

export const SHEET: Record<Theme, Sheet> = {
  light: { bg: "#f7f9fd", dot: "#dde4ef", line: "#526680", lineStrong: "#334155", text: "#1e293b", sub: "#4e6076", label: "#364963", shadow: "0 3px 6px rgba(15,23,42,0.09), 0 1px 1px rgba(15,23,42,0.04)" },
  dark: { bg: "#101825", dot: "#1c2738", line: "#a4b6d0", lineStrong: "#e2e8f0", text: "#e5eaf1", sub: "#b7c6da", label: "#cedbea", shadow: "inset 0 1px 0 rgba(255,255,255,0.09), 0 3px 8px rgba(0,0,0,0.35)" },
};

export const TONES: Record<Theme, Record<Layer, Tone>> = {
  light: {
    actor: { area: "#e5ebf4", border: "#a8b5c7", title: "#334155", box: "#ffffff", boxBorder: "#a8b5c7" },
    entry: { area: "#e1eaff", border: "#b4c4ec", title: "#3552a0", box: "#f8faff", boxBorder: "#bccbef" },
    core: { area: "#d9f1e7", border: "#a3d6cf", title: "#16695f", box: "#f5fcfb", boxBorder: "#acdcd5" },
    engine: { area: "#ede6ff", border: "#c4bce9", title: "#564196", box: "#fbfaff", boxBorder: "#c7bfec" },
    data: { area: "#faefd9", border: "#e7cd98", title: "#855610", box: "#fffcf4", boxBorder: "#ead3a6" },
    external: { area: "#f9e4e8", border: "#ebb6c1", title: "#9b3149", box: "#fff6f7", boxBorder: "#eec1ca" },
  },
  dark: {
    actor: { area: "#1c2532", border: "#3a4a5f", title: "#cbd5e1", box: "#1f2a38", boxBorder: "#43546b" },
    entry: { area: "#18213a", border: "#2d3e6c", title: "#a7bcf2", box: "#1c2745", boxBorder: "#354a80" },
    core: { area: "#122b29", border: "#23524c", title: "#86d8cd", box: "#163633", boxBorder: "#2b6159" },
    engine: { area: "#24203a", border: "#48416f", title: "#d1c3ff", box: "#30294c", boxBorder: "#63588d" },
    data: { area: "#2e240e", border: "#584619", title: "#e8c57d", box: "#372c12", boxBorder: "#665222" },
    external: { area: "#311820", border: "#5a2b38", title: "#f2a8b8", box: "#3b1d26", boxBorder: "#693344" },
  },
};

const LAYERS: Layer[] = ["actor", "entry", "core", "engine", "data", "external"];
const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** CSS variable for a sheet colour or a layer's tone, e.g. paperVar("line"), paperVar("core", "area"). */
export function paperVar(name: keyof Sheet): string;
export function paperVar(layer: Layer, part: keyof Tone): string;
export function paperVar(a: string, b?: string): string {
  return b ? `var(--rp-${a}-${kebab(b)})` : `var(--rp-${kebab(a)})`;
}

function vars(theme: Theme): string {
  const out: string[] = [];
  for (const [k, v] of Object.entries(SHEET[theme])) out.push(`--rp-${kebab(k)}:${v}`);
  for (const layer of LAYERS) for (const [k, v] of Object.entries(TONES[theme][layer])) out.push(`--rp-${layer}-${kebab(k)}:${v}`);
  return out.join(";");
}

/** The stylesheet defining the paper colours, light by default and dark under the app's .dark class. */
export const paperCss = () => `.repo-paper{${vars("light")}}.dark .repo-paper{${vars("dark")}}`;

/** Group kinds from engine v1 analyses (no layers), mapped to the layer whose colours they use. */
const LAYER_FOR_KIND: Record<string, Layer> = {
  frontend: "entry",
  api: "entry",
  backend: "core",
  worker: "engine",
  library: "engine",
  infra: "engine",
  tooling: "engine",
  data: "data",
  external: "external",
};
export const layerForKind = (kind: string): Layer => LAYER_FOR_KIND[kind] ?? "core";
