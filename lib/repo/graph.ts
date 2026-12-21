import { z } from "zod";

/** Caps that keep a repository diagram readable. Enforced on the model's answer (too many is an error to fix). */
export const GRAPH_LIMITS = { parts: 30, groups: 8, edges: 60, pathsPerPart: 25, paragraphs: 6 } as const;

export const GROUP_KINDS = ["frontend", "backend", "api", "data", "worker", "infra", "library", "external", "tooling", "docs", "tests", "other"] as const;
export const PART_KINDS = ["code", "ui", "service", "database", "queue", "storage", "config", "external"] as const;

const Id = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/, "ids are letters, digits, - and _ (up to 40)");
/** Plain text, trimmed and cut to `max` characters (never rendered as HTML or Markdown). */
const text = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\s+/g, " ").trim().slice(0, max))
    .pipe(z.string().min(1, "must not be empty"));

export const RepoGraph = z.object({
  summary: text(400),
  howItWorks: z.array(text(900)).min(1).max(GRAPH_LIMITS.paragraphs),
  groups: z
    .array(z.object({ id: Id, label: text(40), kind: z.enum(GROUP_KINDS).catch("other") }))
    .min(1)
    .max(GRAPH_LIMITS.groups, `at most ${GRAPH_LIMITS.groups} groups: merge related areas`),
  parts: z
    .array(
      z.object({
        id: Id,
        label: text(50),
        group: Id,
        kind: z.enum(PART_KINDS).catch("code"),
        description: text(300),
        paths: z.array(z.string().max(400)).max(GRAPH_LIMITS.pathsPerPart),
      }),
    )
    .min(2)
    .max(GRAPH_LIMITS.parts, `at most ${GRAPH_LIMITS.parts} parts: group big folders into one part`),
  edges: z.array(z.object({ from: Id, to: Id, label: z.string().transform((s) => s.replace(/\s+/g, " ").trim().slice(0, 40)) })).max(GRAPH_LIMITS.edges),
});
export type RepoGraph = z.infer<typeof RepoGraph>;
export type RepoPart = RepoGraph["parts"][number];

/** The same shape for the model's structured output. */
const s = { type: "string" };
export const RepoGraphJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "howItWorks", "groups", "parts", "edges"],
  properties: {
    summary: s,
    howItWorks: { type: "array", items: s },
    groups: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["id", "label", "kind"], properties: { id: s, label: s, kind: { type: "string", enum: [...GROUP_KINDS] } } },
    },
    parts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "label", "group", "kind", "description", "paths"],
        properties: { id: s, label: s, group: s, kind: { type: "string", enum: [...PART_KINDS] }, description: s, paths: { type: "array", items: s } },
      },
    },
    edges: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["from", "to", "label"], properties: { from: s, to: s, label: s } },
    },
  },
} as const;

/** Node positions computed by the worker (ELK). Parts are placed relative to their group. */
export type Box = { x: number; y: number; width: number; height: number };
export type RepoLayout = {
  width: number;
  height: number;
  groups: Record<string, Box>;
  parts: Record<string, Box>;
  edges: { from: string; to: string; points: { x: number; y: number }[] }[];
};

/** Paths as the model may write them ("./src/", "/src") in the tree's form ("src"). */
export function normalizePath(p: string): string {
  return p.trim().replace(/^\.?\/+/, "").replace(/\/+$/, "");
}

/**
 * Checks the model's answer against the repository and makes it safe to show:
 * - the shape and the caps (Zod);
 * - every path must exist in the fetched tree (others are dropped; folders are kept with a trailing "/"); a part left with no path is dropped, except
 *   outside services (kind "external"), which have no files;
 * - arrows must join two different parts that exist (duplicates removed); unknown groups go to "Other".
 * Returns the cleaned graph, or the problems to send back to the model.
 */
export function checkGraph(raw: unknown, tree: { files: Set<string>; dirs: Set<string> }): { ok: true; graph: RepoGraph; dropped: number } | { ok: false; problems: string[] } {
  const parsed = RepoGraph.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, problems: parsed.error.issues.slice(0, 12).map((i) => `${i.path.join(".") || "answer"}: ${i.message}`) };
  }
  const g = parsed.data;
  let dropped = 0;
  const seen = new Set<string>();
  const parts: RepoPart[] = [];
  for (const p of g.parts) {
    if (seen.has(p.id)) continue;
    const paths = [...new Set(p.paths.map(normalizePath))].filter((x) => x && (tree.files.has(x) || tree.dirs.has(x)));
    dropped += p.paths.length - paths.length;
    if (!paths.length && p.kind !== "external") continue;
    seen.add(p.id);
    // Folders keep a trailing "/" so links and icons know them from files.
    parts.push({ ...p, paths: p.kind === "external" ? [] : paths.map((x) => (tree.dirs.has(x) ? `${x}/` : x)) });
  }
  if (parts.length < 2) {
    return { ok: false, problems: ["fewer than 2 parts point at files that exist in this repository: use paths exactly as listed in the file tree"] };
  }
  const groupIds = new Set(g.groups.map((x) => x.id));
  const groups = g.groups.filter((x, i, a) => a.findIndex((y) => y.id === x.id) === i);
  for (const p of parts) {
    if (!groupIds.has(p.group)) {
      if (!groupIds.has("other")) {
        if (groups.length >= GRAPH_LIMITS.groups) p.group = groups[groups.length - 1].id;
        else {
          groups.push({ id: "other", label: "Other", kind: "other" });
          groupIds.add("other");
          p.group = "other";
        }
      } else p.group = "other";
    }
  }
  const used = new Set(parts.map((p) => p.group));
  const edgeKeys = new Set<string>();
  const edges = g.edges.filter((e) => {
    const key = `${e.from}>${e.to}`;
    if (e.from === e.to || !seen.has(e.from) || !seen.has(e.to) || edgeKeys.has(key)) return false;
    edgeKeys.add(key);
    return true;
  });
  return { ok: true, graph: { ...g, groups: groups.filter((x) => used.has(x.id)), parts, edges }, dropped };
}
