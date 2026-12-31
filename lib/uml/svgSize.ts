/** A drawing's own size in px, from the <svg> tag that PlantUML writes. Null when it doesn't say. */
export function svgSize(svg: string | null): { width: number; height: number } | null {
  const tag = svg?.match(/<svg\b[^>]*>/)?.[0];
  if (!tag) return null;
  const attr = (name: string) => Number(tag.match(new RegExp(`\\s${name}="([\\d.]+)(?:px)?"`))?.[1]);
  const box = tag.match(/\sviewBox="[\d.-]+[ ,]+[\d.-]+[ ,]+([\d.]+)[ ,]+([\d.]+)"/);
  const width = attr("width") || Number(box?.[1]);
  const height = attr("height") || Number(box?.[2]);
  return width > 0 && height > 0 ? { width: Math.round(width), height: Math.round(height) } : null;
}
