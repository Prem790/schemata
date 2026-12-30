/** Sizes for a diagram shown inside its card. */

export type Size = { w: number; h: number };

/** Below this scale PlantUML's labels are too small to read, so a wider diagram opens cropped and can be moved. */
export const READABLE = 0.85;
/** White space around the drawing, on each side. */
export const SHEET_PAD = 16;

/** The drawing's own size, read from the SVG so the card has its height before the picture loads. */
export function svgSize(svg: string): Size | null {
  const tag = /<svg\b[^>]*>/i.exec(svg)?.[0];
  if (!tag) return null;
  const px = (name: string) => Number(new RegExp(`\\s${name}="([\\d.]+)(?:px)?"`, "i").exec(tag)?.[1] ?? 0);
  const box = /viewBox="[\d.-]+[ ,]+[\d.-]+[ ,]+([\d.]+)[ ,]+([\d.]+)"/i.exec(tag);
  const w = px("width") || Number(box?.[1] ?? 0);
  const h = px("height") || Number(box?.[2] ?? 0);
  return w > 0 && h > 0 ? { w, h } : null;
}

/** The whole drawing in view. */
export function fitScale(d: Size, area: Size): number {
  return Math.min(1, (area.w - SHEET_PAD * 2) / d.w, (area.h - SHEET_PAD * 2) / d.h);
}

/** The first view: as wide as the card, but never too small to read. */
export function openScale(d: Size, width: number): number {
  return Math.min(1, Math.max(READABLE, (width - SHEET_PAD * 2) / d.w));
}

/**
 * Which cards share a row on a wide screen: two neighbours whose drawings both fit at a readable size. Returns the
 * cards' indexes by row.
 */
export function packRows(widths: (number | null)[], total: number, gap = 16): number[][] {
  const frame = SHEET_PAD * 2 + 28;
  const need = (w: number) => Math.max(340, w * READABLE + frame);
  const rows: number[][] = [];
  for (let i = 0; i < widths.length; i++) {
    const a = widths[i];
    const b = widths[i + 1];
    if (a && b && need(a) + need(b) + gap <= total) rows.push([i, ++i]);
    else rows.push([i]);
  }
  return rows;
}
