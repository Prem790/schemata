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

/** Room taken by a group's title (drawn in small capitals at its top left). */
export const titleWidth = (label: string) => Math.round(label.length * 8.2 + 32);

const labelSize = (text: string) => ({ width: Math.round(text.length * 6.5 + 12), height: 18 });

export const overlaps = (a: Box, b: Box, gap = 3) =>
  a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;

/**
 * Puts each arrow's label on its line (centred on a straight piece, with a background when drawn), choosing the first
 * spot that covers no box and no label already placed: the longest pieces first, at the middle, then nearer either
 * end. Main arrows are placed before secondary ones, so the arrows shown by default get the best spots.
 */
export function placeLabels(edges: { text: string; points: Point[]; secondary: boolean }[], boxes: Box[]): (Box | null)[] {
  const placed: Box[] = [];
  const out: (Box | null)[] = edges.map(() => null);
  const order = edges.map((_, i) => i).sort((a, b) => Number(edges[a].secondary) - Number(edges[b].secondary));
  for (const i of order) {
    const { text, points } = edges[i];
    if (!text || points.length < 2) continue;
    const size = labelSize(text);
    const pieces = points
      .slice(0, -1)
      .map((a, k) => ({ a, b: points[k + 1], len: Math.abs(points[k + 1].x - a.x) + Math.abs(points[k + 1].y - a.y) }))
      .sort((p, q) => q.len - p.len);
    let best: Box | null = null;
    search: for (const { a, b } of pieces) {
      for (const t of [0.5, 0.32, 0.68, 0.2, 0.8, 0.12, 0.88]) {
        const cx = a.x + (b.x - a.x) * t;
        const cy = a.y + (b.y - a.y) * t;
        const box = { x: cx - size.width / 2, y: cy - size.height / 2, ...size };
        if (boxes.some((n) => overlaps(box, n)) || placed.some((l) => overlaps(box, l, 2))) continue;
        best = box;
        break search;
      }
    }
    if (best) {
      placed.push(best);
      out[i] = best;
    }
  }
  return out;
}
