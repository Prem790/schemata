/**
 * A repository diagram: groups (coloured areas), parts (boxes) and arrows. Built by the engine (lib/repo/analyse.ts)
 * and checked by code before it is saved, so the page only draws it.
 *
 * Engine v1 analyses (one model call) have no layers, main files or arrow types; those fields are optional.
 */

/** Diagram layers, top to bottom: who uses it, the entry points, the core, engines and adapters, data, outside services. */
export const LAYERS = ["actor", "entry", "core", "engine", "data", "external"] as const;
export type Layer = (typeof LAYERS)[number];

/** Group kinds from engine v1, still used for colours (each layer maps to one). */
export const GROUP_KINDS = ["frontend", "backend", "api", "data", "worker", "infra", "library", "external", "tooling", "docs", "tests", "other"] as const;
export const KIND_FOR_LAYER: Record<Layer, (typeof GROUP_KINDS)[number]> = {
  actor: "other",
  entry: "api",
  core: "backend",
  engine: "library",
  data: "data",
  external: "external",
};

export type RepoGroup = { id: string; label: string; kind: string; layer?: Layer };
export type RepoPart = {
  id: string;
  label: string;
  group: string;
  /** "actor" (who uses the project; no files), "external" (an outside service; no files), or code ("code", "ui"...). */
  kind: string;
  description: string;
  /** Files and folders (folders end with "/"), as they are in the repository. */
  paths: string[];
  /** The file to read first, shown under the label. */
  main?: string | null;
  /** Files in the part's paths. */
  fileCount?: number;
  /** For actors (engine v3+): a person, a program or a service, for its icon. */
  boundary?: "environment" | "dependency" | "remote";
  /** No proven path from an actor. */
  secondary?: boolean;
  actorKind?: "person" | "program" | "service";
};
export type RepoEdge = {
  from: string;
  to: string;
  label: string;
  /** "code": the import graph shows it; "inferred": the model's reading. */
  source?: "code" | "inferred";
  /** One concrete source reference when the analyser captured it. */
  evidence?: { kind: "import" | "call" | "interface"; file: string; line?: number; via?: string; target?: string };

  primary?: boolean;
  weight?: number;
  /** Engine v3: drawn only when one of its ends is hovered or selected (each box shows its 3 strongest arrows). */
  secondary?: boolean;
};
export type RepoGraph = {
  summary: string;
  /** Short paragraphs on how it works (v2: one per section of the overview, "Heading: bullets"). */
  howItWorks: string[];
  groups: RepoGroup[];
  parts: RepoPart[];
  edges: RepoEdge[];
};

/**
 * Node positions computed by the worker (ELK). Layout v2 (engine v3): every box is in the whole diagram's
 * coordinates, actors have no group box, and arrows carry their label's box. Older layouts place parts relative to
 * their group; `partBox` reads both.
 */
export type Box = { x: number; y: number; width: number; height: number };
export type Point = { x: number; y: number };
export type RepoLayout = {
  v?: 2;
  width: number;
  height: number;
  groups: Record<string, Box>;
  parts: Record<string, Box>;
  edges: { from: string; to: string; points: Point[]; label?: Box | null }[];
};

/** A part's box in the whole diagram's coordinates, for any layout version. */
export function partBox(layout: RepoLayout, part: Pick<RepoPart, "id" | "group">): Box | null {
  const b = layout.parts[part.id];
  if (!b) return null;
  if (layout.v === 2) return b;
  const g = layout.groups[part.group];
  return g ? { ...b, x: g.x + b.x, y: g.y + b.y } : null;
}

/** Paths as the model may write them ("./src/", "/src") in the tree's form ("src"). */
export function normalizePath(p: string): string {
  return p.trim().replace(/^\.?\/+/, "").replace(/\/+$/, "");
}
