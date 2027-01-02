import { type DiagramShapes, TITLE_FONT, diagramShapes } from "./draw";
import type { Layer, RepoGraph, RepoLayout } from "./graph";
import { FILE_GLYPH, ICON, iconSvg } from "./icons";
import { BOX, TWO_LINES, textWidth } from "./layoutText";
import { SHEET, type Sheet, TONES, type Theme, type Tone, paperVar } from "./palette";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const round = (n: number) => Math.round(n * 10) / 10;
export const FONT = "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
export const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

export type PaperColours = { sheet: (k: keyof Sheet) => string; tone: (layer: Layer, k: keyof Tone) => string };
/** Colours as CSS variables (the page: they follow the theme) or as hex values (files: the selected theme). */
export const cssColours: PaperColours = { sheet: (k) => paperVar(k), tone: (l, k) => paperVar(l, k) };
export const hexColours = (theme: Theme = "light"): PaperColours => ({ sheet: (k) => SHEET[theme][k], tone: (l, k) => TONES[theme][l][k] });

/**
 * An arrow's head as its own shape. In the link-preview image an SVG marker costs the web server about 50 ms per arrow;
 * this looks the same and costs nothing.
 */
function arrowHead(d: string, width: number, colour: string): string {
  const n = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const [x, y] = n.slice(-2);
  let i = n.length - 4;
  while (i > 0 && n[i] === x && n[i + 1] === y) i -= 2;
  if (i < 0) return "";
  const length = Math.hypot(x - n[i], y - n[i + 1]) || 1;
  const [ux, uy] = [(x - n[i]) / length, (y - n[i + 1]) / length];
  const [long, half] = [5.85 * width, 2.9 * width];
  const at = (back: number, side: number) => `${round(x - ux * back - uy * side)},${round(y - uy * back + ux * side)}`;
  return `<path d="M${at(0, 0)} L${at(long, half)} L${at(long, -half)} z" fill="${colour}"/>`;
}

/**
 * The diagram as SVG markup (no outer <svg>), in the paper look: pastel group areas with their titles, quiet
 * arrows (dashed when inferred, left out when secondary unless `allArrows`), small labels on the arrows, then the
 * boxes with their main file. All text is escaped; ids are prefixed so two diagrams on a page don't clash.
 * `schematic` draws only areas, arrows and boxes, with no text: for the link-preview image, whose renderer has no fonts
 * for text inside an embedded SVG (labels would be empty plates).
 * `only` gives one layer at a time (the areas, the arrows with their labels, or the boxes with the area titles), for the homepage, which
 * stacks them; its shadows are plain shapes instead of filters, so the map can move cheaply.
 */
export function diagramSvgBody(
  s: DiagramShapes,
  c: PaperColours,
  opts: { interactive?: boolean; idPrefix?: string; allArrows?: boolean; schematic?: boolean; only?: "areas" | "lines" | "boxes" } = {},
): string {
  const id = opts.idPrefix ?? "rp";
  // A blurred shadow costs the link-preview renderer about 0.2 s per box, all of it on the web server's only thread.
  const flat = !!opts.only || !!opts.schematic;
  const areas: string[] = [];
  const lines: string[] = [];
  const boxes: string[] = [];
  const out: string[] = opts.schematic ? [] : [
    `<defs><marker id="${id}-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0,0.5 L10,5 L0,9.5 z" fill="${c.sheet("line")}"/></marker>` +
      `<filter id="${id}-s" x="-10%" y="-20%" width="120%" height="150%"><feDropShadow dx="0" dy="1" stdDeviation="1.2" flood-color="#0f172a" flood-opacity="0.08"/></filter></defs>`,
  ];
  for (const b of s.bands) {
    areas.push(`<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="14" fill="${c.tone(b.layer, "area")}" stroke="${c.tone(b.layer, "border")}" stroke-width="1"/>`);
  }
  const edges = s.edges.filter((e) => opts.allArrows || !e.secondary);
  for (const e of edges) {
    lines.push(`<path d="${e.d}" fill="none" stroke="${c.sheet("line")}" stroke-width="${e.primary ? 1.85 : 1.3}"${e.dashed ? ` stroke-dasharray="4 4"` : ""} ${opts.schematic ? "/>" + arrowHead(e.d, e.primary ? 1.85 : 1.3, c.sheet("line")) : `marker-end="url(#${id}-a)"/>`}`);
  }
  for (const e of edges) {
    if (!e.label || opts.schematic) continue;
    const l = e.label;
    lines.push(`<rect x="${l.x}" y="${l.y + 2}" width="${l.width}" height="${l.height - 4}" rx="3" fill="${l.on ? c.tone(l.on, "area") : c.sheet("bg")}"/>`);
    lines.push(`<text x="${l.x + l.width / 2}" y="${l.y + l.height / 2 + 3.4}" text-anchor="middle" font-size="10.5" font-family="${MONO}" fill="${c.sheet("label")}">${esc(l.text)}</text>`);
  }
  // Group titles above the arrows, on a plate of the area's colour, so a line passing under never hides the text.
  for (const b of opts.schematic ? [] : s.bands) {
    const t = b.title;
    const titles = opts.only ? boxes : lines;
    titles.push(`<rect x="${t.x}" y="${t.y}" width="${t.width}" height="${t.height}" rx="4" fill="${c.tone(b.layer, "area")}"/>`);
    titles.push(`<text x="${t.x + 7}" y="${t.y + 13.5}" font-size="${TITLE_FONT}" font-weight="600" fill="${c.tone(b.layer, "title")}">${esc(t.text)}</text>`);
  }
  for (const n of s.nodes) {
    const actor = n.shape === "actor";
    const icon = c.tone(n.layer, "title");
    if (flat) boxes.push(`<rect x="${n.x}" y="${n.y + 3}" width="${n.width}" height="${n.height}" rx="${actor ? n.height / 2 : 9}" fill="#0f172a" fill-opacity="0.14"/>`);
    boxes.push(
      `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="${actor ? n.height / 2 : 9}" fill="${c.tone(n.layer, "box")}" stroke="${c.tone(n.layer, "boxBorder")}" stroke-width="1"${flat ? "" : ` filter="url(#${id}-s)"`}/>`,
    );
    if (opts.schematic) continue;
    const two = n.lines.length > 1;
    const size = two ? TWO_LINES.font : 13;
    const middle = n.y + n.height / 2;
    const base = middle + (two ? (n.sub ? -11 : -3) : n.sub ? -2.5 : 4.3);
    const name = (x: number) =>
      n.lines.map((line, i) => `<text x="${x}" y="${round(base + i * TWO_LINES.leading)}" font-size="${size}" font-weight="600" fill="${c.sheet("text")}">${esc(line)}</text>`).join("");
    if (actor) {
      // Icon and name centred together.
      const width = Math.max(...n.lines.map((line) => textWidth(line, size)));
      const left = n.x + (n.width - (ICON.size + ICON.gap + width)) / 2;
      boxes.push(iconSvg(n.icon, round(left), round(base - 10.8), ICON.size, icon));
      boxes.push(name(round(left + ICON.size + ICON.gap)));
      continue;
    }
    boxes.push(iconSvg(n.icon, n.x + BOX.pad, round(base - 10.8), ICON.size, icon));
    boxes.push(name(n.x + BOX.textX));
    if (!n.sub) continue;
    const subBase = middle + (two ? 17 : 13);
    const badge = n.badge;
    boxes.push(`<text x="${n.x + BOX.textX}" y="${subBase}" font-size="10.5" font-family="${MONO}" fill="${c.sheet("sub")}">${esc(n.sub)}</text>`);
    if (badge) {
      const bx = n.x + n.width - BOX.pad - badge.width;
      const by = subBase - 10.5;
      const ink = c.tone(n.layer, "title");
      boxes.push(`<g><title>${esc(badge.title)}</title>`);
      boxes.push(`<rect x="${round(bx)}" y="${round(by)}" width="${badge.width}" height="${BOX.badgeHeight}" rx="7" fill="${c.tone(n.layer, "area")}"/>`);
      boxes.push(`<path d="${FILE_GLYPH}" transform="translate(${round(bx + BOX.badgePad - 1)} ${round(by + 3)}) scale(0.333)" fill="none" stroke="${ink}" stroke-width="2.4" stroke-linejoin="round"/>`);
      boxes.push(`<text x="${round(bx + BOX.badgePad + BOX.badgeGlyph)}" y="${round(by + 10)}" font-size="${BOX.badgeFont}" font-weight="500" fill="${ink}">${esc(badge.text)}</text></g>`);
    }
  }
  if (opts.only === "areas") return areas.join("\n");
  if (opts.only === "boxes") return boxes.join("\n");
  out.push(...(opts.only ? [] : areas), ...lines);
  if (opts.only) return out.join("\n");
  out.push(...boxes);
  if (opts.interactive) for (const n of s.nodes) {
    out.push(`<rect data-repo-part="${esc(n.id)}" x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" fill="transparent" cursor="pointer"><title>${esc(n.label)}</title></rect>`);
  }
  return out.join("\n");
}

/**
 * The diagram as a standalone SVG file on the selected paper sheet (every value inline so it looks the same anywhere),
 * with the repository's name as a title (leave it empty for none). `allArrows` includes the arrows the page shows only
 * on hover.
 */
export function repoSvg(graph: RepoGraph, layout: RepoLayout, title: string, opts: { allArrows?: boolean; theme?: Theme } = {}): string {
  const s = diagramShapes(graph, layout);
  const c = hexColours(opts.theme);
  const pad = 28;
  const top = title ? 44 : 0;
  const w = Math.ceil(s.width + pad * 2);
  const h = Math.ceil(s.height + pad * 2 + top);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="${FONT}">`,
    `<defs><pattern id="rp-dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="${c.sheet("dot")}"/></pattern></defs>`,
    `<rect width="100%" height="100%" fill="${c.sheet("bg")}"/><rect width="100%" height="100%" fill="url(#rp-dots)"/>`,
    title && `<text x="${pad}" y="${pad + 14}" font-size="17" font-weight="600" fill="${c.sheet("text")}">${esc(title)}</text>`,
    `<g transform="translate(${pad} ${pad + top})">`,
    diagramSvgBody(s, c, { allArrows: opts.allArrows }),
    `</g></svg>`,
  ].join("\n");
}

/** Mermaid flowchart of the same diagram: one subgraph per area, labelled arrows. Labels are quoted and escaped. */
export function repoMermaid(graph: RepoGraph): string {
  const q = (s: string) => `"${s.replace(/"/g, "#quot;").replace(/[<>]/g, "")}"`;
  const id = (s: string) => `n_${s.replace(/[^A-Za-z0-9_]/g, "_")}`;
  const lines = ["flowchart TD"];
  for (const g of graph.groups) {
    const parts = graph.parts.filter((x) => x.group === g.id);
    if (g.layer === "actor" || g.id === "actors") {
      for (const p of parts) lines.push(`  ${id(p.id)}([${q(p.label)}])`);
      continue;
    }
    lines.push(`  subgraph ${id(`g_${g.id}`)}[${q(g.label)}]`);
    for (const p of parts) {
      lines.push(p.kind === "external" || p.kind === "database" ? `    ${id(p.id)}[(${q(p.label)})]` : `    ${id(p.id)}[${q(p.label)}]`);
    }
    lines.push("  end");
  }
  for (const e of graph.edges) {
    const arrow = e.source === "inferred" ? "-.->" : "-->";
    lines.push(e.label ? `  ${id(e.from)} ${arrow}|${q(e.label)}| ${id(e.to)}` : `  ${id(e.from)} ${arrow} ${id(e.to)}`);
  }
  return lines.join("\n") + "\n";
}
