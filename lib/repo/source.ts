import type { ReadStats } from "@/lib/db/repos";
import { type TreeEntry, fetchTree, rawFile } from "@/lib/github/repo";
import { TarballTooBigError, fetchTarball } from "@/lib/github/tarball";
import { READ_LIMITS, filterTree, isSkipped, pickKeyFiles } from "./select";
import { countText } from "@/lib/words";

export type SourceFile = { path: string; size: number; text: string | null };

/** A repository at one commit as the engine sees it: every kept file and folder, with text where it was read. */
export type RepoSource = {
  /** "tarball": the whole repository was downloaded; "tree": too big, so only the tree and key files were read. */
  mode: "tarball" | "tree";
  /** Files and folders, shallowest first (dependencies, build output and media left out). */
  entries: TreeEntry[];
  files: Map<string, SourceFile>;
  dirs: Set<string>;
  lastCommitAt: string | null;
  notes: string[];
  stats: ReadStats;
};

const byDepth = (a: TreeEntry, b: TreeEntry) => a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path);

/**
 * A file's text with absurdly long gaps (300 or more spaces or blank lines in a row) closed. The patterns that read
 * imports, routes and settings slow down badly on such gaps, so a file made of them could keep the worker busy for hours.
 */
export const tame = (text: string): string => text.replace(/\s{300,}/g, (gap) => (gap.includes("\n") ? "\n" : " "));

/**
 * Reads a public repository at one commit: the whole repository as one tarball when it is under 50 MB compressed,
 * otherwise (with a note) the file tree and up to 40 key files, as the first version did.
 */
export async function readSource(repo: { owner: string; name: string; sha: string; skipOversized?: boolean }, progress: (text: string) => Promise<void>): Promise<RepoSource> {
  await progress("Downloading the code…");
  try {
    const tar = await fetchTarball(repo.owner, repo.name, repo.sha, { keep: (p) => !isSkipped(p) });
    const files = new Map(tar.files.map((f) => [f.path, { ...f, text: f.text && tame(f.text) }]));
    const dirs = new Set(tar.dirs);
    const entries: TreeEntry[] = [...tar.dirs.map((d) => ({ path: d, type: "dir" as const, size: 0 })), ...tar.files.map((f) => ({ path: f.path, type: "file" as const, size: f.size }))].sort(byDepth);
    const textFiles = tar.files.filter((f) => f.text !== null);
    const notes = tar.truncated ? [`This repository has more than ${countText(tar.files.length)} files: the analysis is based on the first ones read.`] : [];
    return {
      mode: "tarball",
      entries,
      files,
      dirs,
      lastCommitAt: tar.newestMtime,
      notes,
      stats: {
        mode: "tarball",
        treeEntries: entries.length,
        treeSkipped: tar.skipped,
        treeCut: 0,
        treeTruncatedByGitHub: tar.truncated,
        keyFiles: textFiles.length,
        keyFileBytes: tar.textBytes,
      },
    };
  } catch (err) {
    if (repo.skipOversized || !(err instanceof TarballTooBigError)) throw err;
  }

  // Too big to download: the tree and key files with bounded concurrency.
  await progress("Reading the file tree…");
  const tree = await fetchTree(repo.owner, repo.name, repo.sha);
  const filtered = filterTree(tree.entries);
  await progress("Reading the README and key files…");
  const picked = pickKeyFiles(filtered.entries);
  const files = new Map<string, SourceFile>();
  for (const e of filtered.entries) if (e.type === "file") files.set(e.path, { path: e.path, size: e.size, text: null });
  let bytes = 0;
  let read = 0;
  // Refill slots as requests finish instead of waiting for the slowest in each batch.
  const pending = picked.values();
  await Promise.all(Array.from({ length: Math.min(8, picked.length) }, async () => {
    for (const f of pending) {
      const cap = /^readme/i.test(f.path) ? READ_LIMITS.readmeBytes : READ_LIMITS.fileBytes;
      const text = await rawFile(repo.owner, repo.name, repo.sha, f.path, cap);
      if (text === null) continue;
      files.set(f.path, { path: f.path, size: f.size, text: tame(text) });
      bytes += text.length;
      read++;
    }
  }));
  return {
    mode: "tree",
    entries: filtered.entries,
    files,
    dirs: new Set(filtered.entries.filter((e) => e.type === "dir").map((e) => e.path)),
    lastCommitAt: null,
    notes: ["This repository is too big to download in full (over 50 MB): the analysis is based on its file tree and key files."],
    stats: {
      mode: "tree",
      treeEntries: filtered.entries.length,
      treeSkipped: filtered.skipped,
      treeCut: filtered.cut,
      treeTruncatedByGitHub: tree.truncated,
      keyFiles: read,
      keyFileBytes: bytes,
    },
  };
}
