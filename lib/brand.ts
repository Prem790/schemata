/**
 * The Schemata mark: one connector routed through three nodes so it reads as an "S",
 * the way edges bend in our diagrams. Drawn on a 64×64 grid.
 * Shared by the React logo, the favicon files and the link-preview image so they always match.
 */

export const BRAND_FROM = "#6366f1"; // indigo-500
export const BRAND_TO = "#8b5cf6"; // violet-500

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

/** The app-icon version (white mark on the brand gradient) as a standalone SVG string. */
export function tileSvg({ rounded = true }: { rounded?: boolean } = {}): string {
  const [a, b, c] = MARK.nodes;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${MARK.viewBox}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0" stop-color="${BRAND_FROM}"/><stop offset="1" stop-color="${BRAND_TO}"/></linearGradient></defs>` +
    `<rect width="64" height="64" rx="${rounded ? MARK.tileRadius : 0}" fill="url(#g)"/>` +
    `<path d="${MARK.route}" fill="none" stroke="#fff" stroke-width="${MARK.routeWidth}" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle cx="${a.cx}" cy="${a.cy}" r="${a.r}" fill="#fff"/>` +
    `<circle cx="${b.cx}" cy="${b.cy}" r="${b.r}" fill="url(#g)" stroke="#fff" stroke-width="${b.ring}"/>` +
    `<circle cx="${c.cx}" cy="${c.cy}" r="${c.r}" fill="#fff"/>` +
    `</svg>`
  );
}
