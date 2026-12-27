import type { RepoAnalysis } from "@/lib/db/repos";

/** The files of an analysis a question may read: what the diagram and its notes name, never a folder or an odd path. */
export function allowedFiles(a: Pick<RepoAnalysis, "graph" | "insights">): Set<string> {
  return new Set(
    [
      ...a.graph.parts.flatMap((p) => [p.main, ...p.paths]),
      ...(a.insights?.files ?? []).map((f) => f.path),
    ].filter(
      (p): p is string =>
        !!p &&
        !/[\\\x00-\x1f]/.test(p) &&
        p.split("/").every((s) => !!s && s !== "." && s !== ".."),
    ),
  );
}
