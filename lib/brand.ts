/**
 * The Schemata mark: one connector routed through three nodes so it reads as an "S",
 * the way edges bend in our diagrams. Drawn on a 64×64 grid.
 * Shared by the React logo, the favicon files and the link-preview image so they always match.
 */

/** The app icon: a yellow mark on an ink tile. In the app, the logo uses the theme's own colours instead. */
export const BRAND_TILE = "#131924";
export const BRAND_MARK = "#e9ff45";

export const MARK = {
  viewBox: "0 0 64 64",
  route: "M46 16H25a7 7 0 0 0-7 7v2a7 7 0 0 0 7 7h14a7 7 0 0 1 7 7v2a7 7 0 0 1-7 7H18",
  routeWidth: 5,
  /** Start, middle (hollow) and end nodes. */
  nodes: [
    { cx: 46, cy: 16, r: 6 },
    { cx: 32, cy: 32, r: 4.5, ring: 3.5 },
    { cx: 18, cy: 48, r: 6 },
  ],
  tileRadius: 15,
} as const;

/** The app icon as a standalone SVG string. `scale` shrinks the mark, for icons that phones crop. */
export function tileSvg({ rounded = true, scale = 1 }: { rounded?: boolean; scale?: number } = {}): string {
  const [a, b, c] = MARK.nodes;
  const mark =
    `<path d="${MARK.route}" fill="none" stroke="${BRAND_MARK}" stroke-width="${MARK.routeWidth}" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle cx="${a.cx}" cy="${a.cy}" r="${a.r}" fill="${BRAND_MARK}"/>` +
    `<circle cx="${b.cx}" cy="${b.cy}" r="${b.r}" fill="${BRAND_TILE}" stroke="${BRAND_MARK}" stroke-width="${b.ring}"/>` +
    `<circle cx="${c.cx}" cy="${c.cy}" r="${c.r}" fill="${BRAND_MARK}"/>`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK.viewBox}">` +
    `<rect width="64" height="64" rx="${rounded ? MARK.tileRadius : 0}" fill="${BRAND_TILE}"/>` +
    (scale === 1 ? mark : `<g transform="translate(32 32) scale(${scale}) translate(-32 -32)">${mark}</g>`) +
    `</svg>`
  );
}
