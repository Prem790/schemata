import { Readable, Transform, pipeline } from "node:stream";
import { createGunzip } from "node:zlib";
import { GitHubBusyError, RepoUnavailableError } from "./client";

/** What we read from a repository's tarball, at most. Agreed caps; the worker stays well under its 512 MB. */
export const TARBALL_LIMITS = {
  /** Repositories bigger than this (compressed) are read from the file tree and key files instead. */
  compressedBytes: 50 * 1024 * 1024,
  /** Text is kept for files up to this size; bigger files are listed but not read. */
  fileBytes: 200_000,
  /** Text kept in total. */
  totalTextBytes: 30 * 1024 * 1024,
  /** Files listed at most; past this the tree is marked incomplete. */
  files: 20_000,
} as const;

/** The repository is over the compressed-size cap: read it another way. */
export class TarballTooBigError extends Error {}

export type TarFile = {
  path: string;
  size: number;
  /** The file's text; null for binary files, files over the size cap, or once the total text cap is reached. */
  text: string | null;
};
export type Tarball = {
  files: TarFile[];
  dirs: string[];
  /** The newest modification time in the archive (GitHub sets it to the commit's date), as an ISO string. */
  newestMtime: string | null;
  /** True when the file cap was reached and the rest of the archive wasn't read. */
  truncated: boolean;
  /** Entries left out by `keep` (dependencies, build output, media...). */
  skipped: number;
  textBytes: number;
};

type Limits = { [K in keyof typeof TARBALL_LIMITS]: number };
export type TarballOptions = {
  /** Whether to list a path at all (false: dependencies, build output, media...). */
  keep: (path: string) => boolean;
  limits?: Partial<Limits>;
};

/**
 * Downloads a public repository at one commit as a gzipped tarball (one request to codeload.github.com, which is not
 * counted against the API limit) and reads it as a stream: the archive is never written to disk or held whole in
 * memory, and the download stops as soon as a cap is reached.
 */
export async function fetchTarball(owner: string, name: string, sha: string, opts: TarballOptions): Promise<Tarball> {
  const limits: Limits = { ...TARBALL_LIMITS, ...opts.limits };
  const stop = new AbortController();
  const url = `https://codeload.github.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/tar.gz/${sha}`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { "User-Agent": "schemata.co.in" }, signal: AbortSignal.any([stop.signal, AbortSignal.timeout(120_000)]) });
  } catch (err) {
    throw new GitHubBusyError(`GitHub could not be reached: ${(err as Error).message}`);
  }
  try {
    if (res.status === 404) throw new RepoUnavailableError();
    if (!res.ok || !res.body) throw new GitHubBusyError(`GitHub answered ${res.status} for the repository download.`);
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > limits.compressedBytes) throw new TarballTooBigError(`The repository is ${Math.round(declared / 1048576)} MB compressed.`);
    return await readTarGz(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream<Uint8Array>), opts.keep, limits);
  } finally {
    stop.abort();
  }
}

/** Reads a gzipped tar stream with the caps (exported for tests). */
export async function readTarGz(source: Readable, keep: (path: string) => boolean, limits: Limits): Promise<Tarball> {
  let compressed = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, done) {
      compressed += chunk.length;
      if (compressed > limits.compressedBytes) done(new TarballTooBigError(`The repository is over ${Math.round(limits.compressedBytes / 1048576)} MB compressed.`));
      else done(null, chunk);
    },
  });
  const gunzip = createGunzip();
  pipeline(source, counter, gunzip, () => {}); // errors reach the loop below through `gunzip`

  const out: Tarball = { files: [], dirs: [], newestMtime: null, truncated: false, skipped: 0, textBytes: 0 };
  let newest = 0;
  const dirs = new Set<string>();
  try {
    await walkTar(gunzip, (entry) => {
      const path = stripTop(entry.path);
      if (!path) return "skip";
      if (entry.mtime > newest) newest = entry.mtime;
      if (entry.type === "dir") {
        if (keep(`${path}/x`)) dirs.add(path);
        return "skip";
      }
      if (entry.type !== "file") return "skip"; // symbolic links, devices...
      if (!keep(path)) {
        out.skipped++;
        return "skip";
      }
      if (out.files.length >= limits.files) {
        out.truncated = true;
        return "stop";
      }
      const wantText = entry.size <= limits.fileBytes && out.textBytes + entry.size <= limits.totalTextBytes;
      if (!wantText) {
        out.files.push({ path, size: entry.size, text: null });
        return "skip";
      }
      return (body: Buffer) => {
        const text = toText(body);
        if (text !== null) out.textBytes += body.length;
        out.files.push({ path, size: entry.size, text });
      };
    });
  } finally {
    gunzip.destroy();
  }
  // Folders are taken from the files too (an archive need not list every folder).
  for (const f of out.files) {
    for (let i = f.path.indexOf("/"); i > 0; i = f.path.indexOf("/", i + 1)) dirs.add(f.path.slice(0, i));
  }
  out.dirs = [...dirs].sort();
  out.newestMtime = newest ? new Date(newest * 1000).toISOString() : null;
  return out;
}

/** GitHub's archives put everything under one folder named "<owner>-<repo>-<sha>": paths are taken relative to it. */
function stripTop(path: string): string {
  const i = path.indexOf("/");
  return i < 0 ? "" : path.slice(i + 1).replace(/\/+$/, "");
}

/** Text of a file, or null for binary content (a NUL byte early on). */
function toText(body: Buffer): string | null {
  if (body.subarray(0, 8000).includes(0)) return null;
  return new TextDecoder("utf-8", { fatal: false }).decode(body);
}

/** A long file name is kept in memory while it is read; real ones are under 4 KB. */
const MAX_NAME_BYTES = 1024 * 1024;

type Entry = { path: string; type: "file" | "dir" | "other"; size: number; mtime: number };
/** For each entry: skip it, stop reading, or take its body. */
type Visit = (entry: Entry) => "skip" | "stop" | ((body: Buffer) => void);

/**
 * A small streaming reader for tar archives (ustar, with pax and GNU long names), enough for GitHub's archives.
 * Bodies are only gathered for entries the visitor asks for; everything else is skipped as it streams past.
 */
export async function walkTar(source: AsyncIterable<Buffer>, visit: Visit): Promise<void> {
  let pending: Buffer = Buffer.alloc(0);
  let longPath: string | null = null;
  let current: { entry: Entry | null; meta: "pax" | "long" | null; remaining: number; pad: number; chunks: Buffer[] | null; take: ((b: Buffer) => void) | null } | null = null;

  for await (const chunk of source) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    let off = 0;
    for (;;) {
      if (current) {
        const n = Math.min(current.remaining, pending.length - off);
        if (current.chunks && n) current.chunks.push(pending.subarray(off, off + n));
        off += n;
        current.remaining -= n;
        if (current.remaining > 0) break;
        const p = Math.min(current.pad, pending.length - off);
        off += p;
        current.pad -= p;
        if (current.pad > 0) break;
        const body = current.chunks ? Buffer.concat(current.chunks) : null;
        if (current.meta === "pax" && body) longPath = paxPath(body) ?? longPath;
        else if (current.meta === "long" && body) longPath = body.toString("utf8").replace(/\0.*$/s, "");
        else if (current.take && body) current.take(body);
        current = null;
        continue;
      }
      if (pending.length - off < 512) break;
      const block = pending.subarray(off, off + 512);
      off += 512;
      if (isZero(block)) continue; // the end-of-archive blocks
      const flag = String.fromCharCode(block[156] || 48);
      const size = readNumber(block.subarray(124, 136));
      const mtime = readNumber(block.subarray(136, 148));
      const pad = (512 - (size % 512)) % 512;
      if (flag === "x" || flag === "L") {
        if (size > MAX_NAME_BYTES) throw new Error("The archive has a file name that is far too long.");
        current = { entry: null, meta: flag === "x" ? "pax" : "long", remaining: size, pad, chunks: [], take: null };
        continue;
      }
      if (flag === "g") {
        current = { entry: null, meta: null, remaining: size, pad, chunks: null, take: null };
        continue;
      }
      const name = cString(block.subarray(0, 100));
      const prefix = block.subarray(257, 262).toString() === "ustar" ? cString(block.subarray(345, 500)) : "";
      const path = longPath ?? (prefix ? `${prefix}/${name}` : name);
      longPath = null;
      const type: Entry["type"] = flag === "0" || flag === "7" ? "file" : flag === "5" ? "dir" : "other";
      const action = visit({ path, type, size, mtime });
      if (action === "stop") return;
      current = { entry: null, meta: null, remaining: size, pad, chunks: action === "skip" ? null : [], take: action === "skip" ? null : action };
    }
    // Keep only the unread tail, copied, so the big buffer behind it can be freed.
    pending = off < pending.length ? Buffer.from(pending.subarray(off)) : Buffer.alloc(0);
  }
}

const isZero = (b: Buffer) => {
  for (let i = 0; i < b.length; i++) if (b[i] !== 0) return false;
  return true;
};
const cString = (b: Buffer) => {
  const i = b.indexOf(0);
  return b.subarray(0, i < 0 ? b.length : i).toString("utf8");
};
/** Tar numbers are octal text, or big-endian binary when the first byte's top bit is set. */
function readNumber(b: Buffer): number {
  if (b[0] & 0x80) {
    let n = 0;
    for (let i = 1; i < b.length; i++) n = n * 256 + b[i];
    return n;
  }
  const s = cString(b).trim();
  return s ? parseInt(s, 8) || 0 : 0;
}
/** The "path" record of a pax header ("<length> path=<value>\n" records). */
function paxPath(body: Buffer): string | null {
  // Record lengths count bytes, so the records are cut from the bytes, not from decoded text.
  for (let i = 0; i < body.length; ) {
    const space = body.indexOf(0x20, i);
    if (space < 0) break;
    const len = parseInt(body.subarray(i, space).toString("latin1"), 10);
    if (!len) break;
    const record = body.subarray(space + 1, i + len - 1).toString("utf8");
    if (record.startsWith("path=")) return record.slice(5);
    i += len;
  }
  return null;
}
