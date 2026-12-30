import { countText } from "@/lib/words";

/**
 * The small kind icons on the diagram's boxes, as plain SVG path data on a 24-unit grid, drawn with a stroke (no
 * fill), so the canvas, the server SVG, the downloads and the preview image all draw them the same way.
 * Shapes follow Lucide (ISC licence), the icon set the rest of the app uses.
 */
export type IconKind = "entry" | "core" | "engine" | "data" | "external" | "person" | "program" | "service";

export const ICON_PATHS: Record<IconKind, string> = {
  // log-in: an arrow into a door
  entry: "M10 17l5-5-5-5 M15 12H3 M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4",
  // cpu
  core: "M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M9 9h6v6H9Z M9 1v3 M15 1v3 M9 20v3 M15 20v3 M20 9h3 M20 14h3 M1 9h3 M1 14h3",
  // plug
  engine: "M12 22v-5 M9 8V2 M15 8V2 M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z",
  // database
  data: "M3 5a9 3 0 1 0 18 0a9 3 0 1 0-18 0 M3 5v14a9 3 0 0 0 18 0V5 M3 12a9 3 0 0 0 18 0",
  // cloud
  external: "M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z",
  // user
  person: "M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2 M8 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0",
  // terminal
  program: "M4 17l6-6-6-6 M12 19h8",
  // server
  service: "M4 2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z M4 14h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Z M6 6h.01 M6 18h.01",
};

/** The small file glyph in the file-count badge (Lucide "file"). */
export const FILE_GLYPH = "M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z M14 2v4a2 2 0 0 0 2 2h4";

/** Size of the icon on a box, in diagram units, and the room it takes before the label. */
export const ICON = { size: 13, gap: 6 } as const;

/**
 * Which icon an actor gets: the kind pass 1 gave it (stored from engine v3), else guessed from its name, so older
 * analyses get one too ("API client", "MCP client", "Python caller" are programs).
 */
export function actorIcon(label: string, kind?: string | null): IconKind {
  if (kind === "person" || kind === "program" || kind === "service") return kind;
  if (/\b(service|system|server|webhook|scheduler|cron|queue)\b/i.test(label)) return "service";
  if (/\b(api|client|sdk|caller|program|script|bot|agent|mcp|cli tool|app|ci|pipeline|library)\b/i.test(label)) return "program";
  return "person";
}

/** The icon as SVG markup at (x, y), `size` units wide, in `colour`. */
export function iconSvg(kind: IconKind, x: number, y: number, size: number, colour: string): string {
  const s = Math.round((size / 24) * 1000) / 1000;
  return `<path d="${ICON_PATHS[kind]}" transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${colour}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/** The badge's short text ("12", "1.2k") and its full meaning for tooltips and screen readers ("12 files"). */
export function fileBadge(n: number): { text: string; title: string } {
  const text = n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n);
  return { text, title: `${countText(n)} ${n === 1 ? "file" : "files"}` };
}
