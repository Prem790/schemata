/**
 * The repository analysis engine's version. Raise it whenever the engine changes what it produces (how it reads the
 * code, the prompts, the checks). Each version's result is kept per commit, the newest version is served, and people
 * see "Improved diagram available" on analyses made by an older version.
 *
 * 1: tree + README + key files, one model call (Phase 2 v1).
 * 2: the whole repository as a tarball, facts and the import graph by code, two model passes (understand, map).
 */
export const ENGINE_VERSION = 2;
