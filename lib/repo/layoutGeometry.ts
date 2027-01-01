import type { Box, Point, RepoPart } from "./graph";
import { BOX, badgeOf, subtitleOf, textWidth } from "./layoutText";

export const LAYOUT = {
  partHeight: 52,
  actorHeight: 36,
  externalHeight: 44,
  minWidth: 134,
  maxWidth: 250,
  /** Room inside a group area around its parts: the title above, padding on the sides. */
  bandTop: 32,
  bandSide: 18,
  bandBottom: 16,
  margin: 8,
} as const;

/**
 * A box's size: room for the icon and the label, and for the main file's name with the file-count badge, within
 * the minimum and maximum widths (longer names are cut with "…" when drawn).
 */
export function boxSize(part: Pick<RepoPart, "kind" | "label" | "main" | "paths" | "fileCount">): { width: number; height: number } {
  const sub = subtitleOf(part);
  const badge = badgeOf(part);
  const labelRow = BOX.textX + textWidth(part.label, 13) + BOX.pad + 8;
  const subRow = sub ? BOX.textX + sub.length * 6.6 + (badge ? BOX.badgeGap + badge.width : 0) + BOX.pad + 4 : 0;
  const content = Math.max(labelRow, subRow);
  const width = Math.round(Math.max(part.kind === "actor" ? 108 : LAYOUT.minWidth, Math.min(LAYOUT.maxWidth, content)));
  const height = part.kind === "actor" ? LAYOUT.actorHeight : part.kind === "external" || !sub ? LAYOUT.externalHeight : LAYOUT.partHeight;
  return { width, height };
}

/** Size of a group title, in the map's own units. */
export const TITLE_FONT = 11.5;

/** A group's name as the analysis wrote it, cut to fit along the top of its area. */
export function titleText(label: string, room: number): string {
  const chars = Array.from(label);
  let text = label;
  while (chars.length > 1 && textWidth(text, TITLE_FONT) > room) {
    chars.pop();
    text = `${chars.join("").trimEnd()}…`;
  }
  return text;
}

/** A group's title on its plate, at the top left of its area. */
export function titlePlate(label: string, area: Box): Box & { text: string } {
  const text = titleText(label, area.width - 28);
  return { x: area.x + 8, y: area.y + 6, width: Math.ceil(textWidth(text, TITLE_FONT) + 14), height: 19, text };
}

const labelSize = (text: string) => ({ width: Math.round(text.length * 6.5 + 12), height: 18 });

export const overlaps = (a: Box, b: Box, gap = 3) =>
  a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;

/** The straight pieces of a route, as flat boxes. */
export const pieces = (points: Point[]): Box[] =>
  points.slice(1).map((p, i) => ({ x: Math.min(p.x, points[i].x), y: Math.min(p.y, points[i].y), width: Math.abs(p.x - points[i].x), height: Math.abs(p.y - points[i].y) }));

type Line = { points: Point[]; secondary?: boolean };
/**
 * Where a group's title goes: the first spot along the top of its area that no arrow or label crosses, else the one
 * crossed least. An arrow shown only on hover counts for less than one always there. `crossed`: arrows always there
 * that still run through it.
 */
export function placeTitle(label: string, area: Box, edges: Line[], labels: Box[]) {
  const plate = titlePlate(label, area);
  const near = edges.flatMap((e) => pieces(e.points).filter((p) => p.y < plate.y + plate.height + 2 && p.y + p.height > plate.y - 2).map((p) => ({ p, hidden: !!e.secondary })));
  const covers = labels.filter((l) => l.y < plate.y + plate.height + 2 && l.y + l.height > plate.y - 2);
  let best = { x: plate.x, cost: Number.POSITIVE_INFINITY, crossed: 0 };
  for (let x = plate.x; x === plate.x || x + plate.width <= area.x + area.width - 8; x += 6) {
    const spot = { ...plate, x };
    const hits = near.filter(({ p }) => overlaps(p, spot, 2));
    const crossed = hits.filter((h) => !h.hidden).length;
    const cost = crossed * 10 + hits.length - crossed + covers.filter((l) => overlaps(l, spot, 2)).length * 10;
    if (cost < best.cost) best = { x, cost, crossed };
    if (!cost) break;
  }
  return { ...plate, x: Math.round(best.x), crossed: best.crossed };
}

/** What a label's spot costs: another label's arrow under it, its own arrowhead hidden, an area's border cut. */
const COST = { line: 100, hiddenLine: 12, tip: 60, outside: 45, border: 4 };

/**
 * Puts each arrow's label on its line, where it covers no box, no title and no other label, and as few other arrows as
 * possible. A label is centred on a straight piece when it can be; between close arrows it slides sideways, still
 * touching its own. With no clear spot at all it is left out rather than drawn over something. `order`: which labels
 * choose first (default: the arrows always shown). `within`: the area a label should stay in, for an arrow inside one.
 * `areas`: the groups' areas, whose borders a label crosses only when that is the better spot.
 */
export function placeLabels(
  edges: { text: string; points: Point[]; secondary: boolean; within?: Box }[],
  boxes: Box[],
  order = edges.map((_, i) => i).sort((a, b) => Number(edges[a].secondary) - Number(edges[b].secondary)),
  areas: Box[] = [],
): (Box | null)[] {
  const out: (Box | null)[] = edges.map(() => null);
  const lines = edges.flatMap((e, edge) => pieces(e.points).map((p) => ({ p, edge, hidden: e.secondary })));
  const choose = (i: number): { box: Box; cost: number } | null => {
    const { text, points, secondary, within } = edges[i];
    if (!text || points.length < 2) return null;
    const size = labelSize(text);
    const others = out.filter((l, j): l is Box => !!l && j !== i);
    const own = pieces(points);
    const longest = Math.max(...own.map((p) => p.width + p.height));
    const tip = points[points.length - 1];
    let best: { box: Box; cost: number } | null = null;
    points.slice(0, -1).forEach((a, k) => {
      const b = points[k + 1];
      const length = own[k].width + own[k].height;
      const upright = own[k].width < 0.5;
      const half = (upright ? size.width : size.height) / 2;
      for (const t of [0.5, 0.41, 0.59, 0.32, 0.68, 0.2, 0.8, 0.12, 0.88]) {
        for (const slide of [0, 0.45, -0.45, 0.85, -0.85, 1.12, -1.12]) {
          // Beside a horizontal piece only: halfway off it, the line would run through the letters.
          if (!upright && slide && Math.abs(slide) < 1) continue;
          const cost = (1 - length / longest) * 24 + Math.abs(t - 0.5) * 20 + Math.abs(slide) * 14;
          if (best && cost >= best.cost) continue;
          const box = {
            x: a.x + (b.x - a.x) * t - size.width / 2 + (upright ? slide * half : 0),
            y: a.y + (b.y - a.y) * t - size.height / 2 + (upright ? 0 : slide * half),
            ...size,
          };
          if (boxes.some((n) => overlaps(box, n)) || others.some((l) => overlaps(box, l, 2))) continue;
          let total = cost;
          const under = new Set<number>();
          for (const line of lines) {
            if (line.edge === i || under.has(line.edge) || !overlaps(box, line.p, 1)) continue;
            under.add(line.edge);
            total += line.hidden && !secondary ? COST.hiddenLine : COST.line;
          }
          if (overlaps(box, { ...tip, width: 0, height: 0 }, 6)) total += COST.tip;
          if (within && (box.x < within.x || box.y < within.y || box.x + box.width > within.x + within.width || box.y + box.height > within.y + within.height)) total += COST.outside;
          if (areas.some((r) => overlaps(box, r, 0) && (box.x < r.x || box.x + box.width > r.x + r.width))) total += COST.border;
          if (!best || total < best.cost) best = { box, cost: total };
        }
      }
    });
    return best;
  };
  // Twice: the first labels chose before the last ones were there.
  for (let round = 0; round < 2; round++) for (const i of order) out[i] = choose(i)?.box ?? null;
  return out;
}
