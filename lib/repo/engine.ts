/**
 * The repository analysis engine's version. Raise it whenever the engine changes what it produces (how it reads the
 * code, the prompts, the checks). Each version's result is kept per commit, the newest version is served, and people
 * see "Improved diagram available" on analyses made by an older version.
 *
 * 1: tree + README + key files, one model call (Phase 2 v1).
 * 2: the whole repository as a tarball, facts and the import graph by code, two model passes (understand, map).
 * 3: top-to-bottom layout by layer with labels on the arrows; actors matched to their entry, an entry module for each
 *    interface, no utility or unconnected boxes, at most 5 arrows per box (3 shown until hovered).
 * 4: ranked orthogonal layout candidates, compact cards and shared typography.
 * 5: code intelligence around the model passes: candidate files, code signals and a module budget; capability files as
 *    modules; one module per file; outside services backed by call sites; library overviews without docs and tooling.
 * 6: versioned workers, runtime boundaries and directed primary flows.
 * 7: protected dispatch edges, compatible runtime groups and application-aware host selection.
 * 8: signal-backed modules, directed path recovery and density-aware layout.
 */
export const ENGINE_VERSION = 8;
// Filtering at claim time protects new jobs even from binaries predating the payload guard.
export const REPO_JOB_KIND = `repo_analysis_v${ENGINE_VERSION}`;
