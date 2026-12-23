import type { RepoPart } from "./graph";
import { ICON, fileBadge } from "./icons";

/**
 * A box's inside, shared by the layout (box sizes) and every renderer: padding, the kind icon before the label, and
 * the file-count badge at the right end of the file-name row.
 */
export const BOX = {
  pad: 11,
  textX: 11 + ICON.size + ICON.gap,
  badgeFont: 9.5,
  badgeHeight: 14,
  badgePad: 5,
  badgeGap: 6,
  badgeGlyph: 10,
} as const;

/** Rough text widths (no fonts in the worker or on the server). */
export const textWidth = (s: string, px: number) =>
  Array.from(s).reduce(
    (sum, c) =>
      sum +
      px * (/[ilI1.,:;!| ']/.test(c) ? 0.34 : /[MW@%mw]/.test(c) ? 0.91 : /[A-Z]/.test(c) ? 0.72 : c.codePointAt(0)! > 255 ? 1.05 : 0.58),
    0,
  );

export function cardText(part: RepoPart, width: number, actor: boolean) {
  const room = width - BOX.textX - BOX.pad;
  const chars = Array.from(part.label);
  let label = part.label;
  while (chars.length && textWidth(label, 12.5) > room) {
    chars.pop();
    label = chars.join("") + "…";
  }
  const pill = actor ? null : badgeOf(part);
  const badge = pill && room - pill.width - BOX.badgeGap >= 40 ? pill : null;
  const count = Math.max(1, Math.floor((room - (badge ? badge.width + BOX.badgeGap : 0)) / 6.6));
  const sub = Array.from(subtitleOf(part));
  return { label, badge, sub: sub.length > count ? sub.slice(0, count - 1).join("") + "…" : sub.join("") };
}

/** The badge's text and width for a part with files, or null. */
export function badgeOf(part: Pick<RepoPart, "kind" | "fileCount">): { text: string; title: string; width: number } | null {
  if (part.kind === "actor" || part.kind === "external" || !part.fileCount) return null;
  const b = fileBadge(part.fileCount);
  // A pill with the number and a small file glyph before it.
  return { ...b, width: Math.round(textWidth(b.text, BOX.badgeFont) + BOX.badgePad * 2 + BOX.badgeGlyph) };
}

/** A path's last name ("src/app/cli.py" → "cli.py", "engines/drivers/" → "drivers"). */
export const baseName = (p: string | null | undefined) => {
  const s = (p ?? "").replace(/\/$/, "");
  return s.slice(s.lastIndexOf("/") + 1);
};

/** What a box shows under its label: the main file's name (or the folder), for code parts. */
export function subtitleOf(part: Pick<RepoPart, "kind" | "main" | "paths">): string {
  if (part.kind === "actor" || part.kind === "external") return "";
  return baseName(part.main ?? part.paths[0] ?? null);
}
