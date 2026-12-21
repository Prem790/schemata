import { RepoUnavailableError, github, rawFile } from "./client";

export type RepoInfo = {
  owner: string;
  name: string;
  description: string | null;
  stars: number;
  defaultBranch: string;
  private: boolean;
};

type ApiRepo = {
  name: string;
  owner: { login: string };
  description: string | null;
  stargazers_count: number;
  default_branch: string;
  private: boolean;
};

/** The repository as GitHub names it now (renamed repositories are followed), or "unchanged" for a matching ETag. */
export async function fetchRepoInfo(owner: string, name: string, etag?: string | null): Promise<{ info: RepoInfo | null; etag: string | null }> {
  const res = await github<ApiRepo>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, { etag });
  if (res.status === 304) return { info: null, etag: res.etag };
  const r = res.data;
  if (r.private) throw new RepoUnavailableError();
  return {
    info: {
      owner: r.owner.login,
      name: r.name,
      description: r.description?.slice(0, 500) ?? null,
      stars: r.stargazers_count ?? 0,
      defaultBranch: r.default_branch,
      private: r.private,
    },
    etag: res.etag,
  };
}

/** The latest commit on a branch (just its id), or "unchanged" for a matching ETag. */
export async function fetchHeadSha(owner: string, name: string, branch: string, etag?: string | null): Promise<{ sha: string | null; etag: string | null }> {
  const res = await github<string>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/commits/${encodeURIComponent(branch)}`,
    { etag, accept: "application/vnd.github.sha", text: true },
  );
  if (res.status === 304) return { sha: null, etag: res.etag };
  const sha = res.data.trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new RepoUnavailableError("This repository has no commits yet.");
  return { sha, etag: res.etag };
}

export type TreeEntry = { path: string; type: "file" | "dir"; size: number };

/** Every file and folder at a commit, in one call. `truncated`: GitHub stopped early (very large repositories). */
export async function fetchTree(owner: string, name: string, sha: string): Promise<{ entries: TreeEntry[]; truncated: boolean }> {
  const res = await github<{ tree: { path: string; mode: string; type: string; size?: number }[]; truncated: boolean }>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/git/trees/${sha}?recursive=1`,
  );
  if (res.status === 304) throw new Error("unexpected 304 for a tree");
  const entries: TreeEntry[] = [];
  for (const e of res.data.tree) {
    // Symbolic links (mode 120000) hold only the path they point to: left out.
    if (e.type === "blob" && e.mode === "120000") continue;
    if (e.type === "blob") entries.push({ path: e.path, type: "file", size: e.size ?? 0 });
    else if (e.type === "tree") entries.push({ path: e.path, type: "dir", size: 0 });
    // "commit" entries are git submodules (other repositories): left out.
  }
  return { entries, truncated: !!res.data.truncated };
}

export { rawFile };
