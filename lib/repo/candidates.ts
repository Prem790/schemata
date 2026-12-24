import { z } from "zod";
import type { ImportGraph } from "./imports";
import { isUtilityModule } from "./rules";
import { isDocumentationSource } from "./signals";
import type { RepoSource } from "./source";
import { isSupporting } from "./supporting";
import type { Understanding } from "./understand";

/**
 * Candidate files (engine v5): the runtime code files, a compact view of each (its main symbols and what it imports)
 * spread across folders, and a module budget that grows with the size of the code. The model picks modules from
 * these instead of guessing from the tree, so it can split real responsibilities rather than merging them.
 */

export const PROJECT_KINDS = ["library", "framework", "service", "web-app", "cli", "pipeline", "monorepo", "infrastructure", "other"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];
export type Profile = { kind: ProjectKind; operation: string; style: string };
export const ProfileSchema = z.object({
  kind: z.enum(PROJECT_KINDS).catch("other"),
  operation: z.string().transform((s) => s.replace(/\s+/g, " ").trim().slice(0, 240)),
  style: z.string().transform((s) => s.replace(/\s+/g, " ").trim().slice(0, 160)),
});

const CODE = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|rb|php|cs|swift|scala|ex|dart|vue|svelte)$/i;
const SYMBOL = /^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:class|function|def|func)\s+([a-zA-Z]\w*)|^(?:module\.)?exports\.(\w+)|^\w+\.(\w+)\s*=\s*function/gm;
const BOUNDARY_FILE = /(^|\/)(?:index|__init__|lib|main|mod)\.[^.]+$/;
const HINT_BUDGET = 12_500;
const HINT_LIMIT = 65;

export type Candidates = {
  /** Runtime code files: not tests, docs, examples, scripts or type declarations. */
  paths: Set<string>;
  /** One line of JSON per file (path, symbols, what it imports), for the prompt. */
  hints: string[];
  /** How many modules the diagram should have, from the amount of runtime code (4 to 16). */
  budget: number;
};

export function candidateFiles(src: Pick<RepoSource, "files">, imports: ImportGraph): Candidates {
  const paths = new Set([...src.files.keys()].filter((p) => CODE.test(p) && !isSupporting(p) && !isDocumentationSource(p) && !p.endsWith(".d.ts")));
  const inbound = new Map<string, number>();
  const links = new Map<string, string[]>();
  for (const [a, b] of imports.edges) {
    if (!paths.has(a) || !paths.has(b)) continue;
    inbound.set(b, (inbound.get(b) ?? 0) + 1);
    links.set(a, [...(links.get(a) ?? []), b]);
  }
  const files = [...paths]
    .sort()
    .map((path) => {
      const text = src.files.get(path)?.text ?? "";
      const symbols = [...text.matchAll(SYMBOL)].map((m) => m[1] || m[2] || m[3]).slice(0, 10);
      const boundary = BOUNDARY_FILE.test(path) || /^(?:module\.exports\s*=|export default )/m.test(text);
      const targets = links.get(path) ?? [];
      const score = (boundary ? 10 : 0) + Math.min(8, inbound.get(path) ?? 0) + Math.min(6, targets.length) + Math.min(4, symbols.length);
      return { path, boundary, symbols, targets: targets.slice(0, 5), score };
    })
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));

  // Round robin across folders, so one big package can't take all the room.
  const byFolder = new Map<string, typeof files>();
  for (const f of files) {
    const dir = f.path.slice(0, f.path.lastIndexOf("/") + 1);
    byFolder.set(dir, [...(byFolder.get(dir) ?? []), f]);
  }
  const hints: string[] = [];
  let room = HINT_BUDGET;
  outer: for (let i = 0; i < 40; i++) {
    for (const bucket of byFolder.values()) {
      const f = bucket[i];
      if (!f) continue;
      const hint = JSON.stringify({ path: f.path, boundary: f.boundary, symbols: f.symbols, imports: f.targets });
      if (hint.length > room) continue;
      hints.push(hint);
      room -= hint.length + 1;
      if (hints.length >= HINT_LIMIT || room < 75) break outer;
    }
  }
  return { paths, hints, budget: moduleBudget(paths.size) };
}

/** 4 modules for a handful of files, about 2·√n in between, 16 at most. */
export const moduleBudget = (files: number) => Math.min(16, Math.max(4, Math.ceil(2 * Math.sqrt(files))));

/**
 * Each file belongs to exactly one module: an explicit file claim beats a folder, and a narrower folder beats its
 * parent. Modules left with no files (or only utility files) are dropped; each keeps its main file if it still owns
 * it, else the most imported file it owns; file counts are recounted.
 */
export function assignModules(modules: Understanding["modules"], files: Iterable<string>, popularity: Map<string, number>): Understanding["modules"] {
  const owned = new Map<string, string[]>(modules.map((m) => [m.id, []]));
  for (const file of [...files].sort()) {
    let winner = "";
    let best = 0;
    for (const m of modules) {
      for (const p of m.paths) {
        const score = file === p ? (file === m.main ? Number.POSITIVE_INFINITY : Number.MAX_SAFE_INTEGER) : p.endsWith("/") && file.startsWith(p) ? p.length : 0;
        if (score > best) {
          winner = m.id;
          best = score;
        }
      }
    }
    if (winner) owned.get(winner)!.push(file);
  }
  return modules.flatMap((m) => {
    const mine = owned.get(m.id)!;
    if (!mine.length || isUtilityModule(mine) || isUtilityModule(m.paths)) return [];
    const ranked = mine
      .filter((p) => !isUtilityModule([p]) && CODE.test(p))
      .sort((a, b) => Number(b === m.main) - Number(a === m.main) || (popularity.get(b) ?? 0) - (popularity.get(a) ?? 0) || a.localeCompare(b));
    const paths = m.paths.filter((p) => mine.some((f) => f === p || (p.endsWith("/") && f.startsWith(p))));
    return [{ ...m, main: ranked[0] ?? m.main, paths, fileCount: mine.length }];
  });
}
