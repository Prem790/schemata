import { config } from "@/lib/config";

/** The repository is private, doesn't exist, or was removed: nothing to retry. */
export class RepoUnavailableError extends Error {
  constructor(message = "This repository is private or doesn't exist. Schemata can only read public repositories.") {
    super(message);
  }
}
/** GitHub is rate-limiting us or failing: worth retrying later. */
export class GitHubBusyError extends Error {}

const API = "https://api.github.com";

export type GitHubResponse<T> = { status: 200; data: T; etag: string | null } | { status: 304; etag: string | null };

/**
 * One GitHub REST API call with our token. Pass the ETag from last time: an unchanged answer comes back as 304, which
 * GitHub doesn't count against the hourly limit.
 */
export async function github<T>(path: string, opts: { etag?: string | null; accept?: string; text?: boolean } = {}): Promise<GitHubResponse<T>> {
  const headers: Record<string, string> = {
    Accept: opts.accept ?? "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "schemata.co.in",
  };
  if (config.githubToken) headers.Authorization = `Bearer ${config.githubToken}`;
  if (opts.etag) headers["If-None-Match"] = opts.etag;
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { headers, signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    throw new GitHubBusyError("GitHub can't be reached right now. Try again in a minute.", { cause: err });
  }
  const etag = res.headers.get("etag");
  if (res.status === 304) return { status: 304, etag: etag ?? opts.etag ?? null };
  if (res.ok) return { status: 200, data: (opts.text ? await res.text() : await res.json()) as T, etag };
  if (res.status === 404 || res.status === 451) throw new RepoUnavailableError();
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get("x-ratelimit-remaining");
    const body = await res.text().catch(() => "");
    if (remaining === "0" || res.status === 429 || /rate limit/i.test(body)) {
      throw new GitHubBusyError("GitHub's rate limit for Schemata is used up for now. Try again in a few minutes.");
    }
    throw new RepoUnavailableError("GitHub refused access to this repository.");
  }
  if (res.status === 409) throw new RepoUnavailableError("This repository is empty.");
  throw new GitHubBusyError(`GitHub isn't answering properly right now (error ${res.status}). Try again in a minute.`);
}

/** A file's text at an exact commit, from raw.githubusercontent.com (not counted against the API limit). */
export async function rawFile(owner: string, name: string, sha: string, path: string, maxBytes: number): Promise<string | null> {
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${sha}/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
  try {
    const res = await fetch(url, { headers: { "User-Agent": "schemata.co.in" }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const reader = res.body?.getReader();
    if (!reader) return null;
    const buf = new Uint8Array(maxBytes);
    let used = 0;
    try {
      while (used < maxBytes) {
        const { value, done } = await reader.read();
        if (done) break;
        const chunk = value.subarray(0, maxBytes - used);
        buf.set(chunk, used);
        used += chunk.length;
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    const slice = buf.subarray(0, used);
    // Binary files (a NUL byte early on) are skipped.
    if (slice.subarray(0, 8000).includes(0)) return null;
    return new TextDecoder("utf-8", { fatal: false }).decode(slice);
  } catch {
    return null;
  }
}
