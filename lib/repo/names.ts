/**
 * Repository addresses on Schemata: schemata.co.in/<owner>/<repo>, the same path as on GitHub. First path segments
 * Schemata uses itself (or may use later) are never read as an owner; such owners open at /r/<owner>/<repo>.
 */
export const RESERVED_FIRST_SEGMENTS = new Set([
  "_next", "about", "account", "admin", "api", "app", "apple-icon.png", "assets", "auth", "blog", "chat", "docs",
  "explore", "favicon.ico", "help", "icon.svg", "icons", "login", "logout", "manifest.webmanifest", "new",
  "opengraph-image", "pricing", "privacy", "public", "r", "repos", "robots.txt", "s", "settings", "signup",
  "sitemap.xml", "static", "terms",
]);

// GitHub's rules: owners are letters, digits and single hyphens (no leading or trailing hyphen, up to 39 characters);
// repository names are letters, digits, ".", "-" and "_" (up to 100 characters, not "." or "..").
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;

export function isReservedOwner(owner: string): boolean {
  return RESERVED_FIRST_SEGMENTS.has(owner.toLowerCase());
}

/** A valid owner and repository name from an address (a trailing ".git" is dropped), or null. */
export function parseRepoName(owner: string, repo: string): { owner: string; name: string } | null {
  let o: string;
  let n: string;
  try {
    o = decodeURIComponent(owner).trim();
    n = decodeURIComponent(repo).trim().replace(/\.git$/i, "");
  } catch {
    return null;
  }
  if (!OWNER.test(o) || !NAME.test(n) || n === "." || n === "..") return null;
  return { owner: o, name: n };
}

/** The page for a repository: /<owner>/<repo>, or /r/<owner>/<repo> when the owner's name is one of ours. */
export function repoPagePath(owner: string, name: string): string {
  return isReservedOwner(owner) ? `/r/${owner}/${name}` : `/${owner}/${name}`;
}

/**
 * Reads a GitHub repository address someone pasted ("https://github.com/owner/repo/tree/main/src", "owner/repo",
 * "git@github.com:owner/repo.git") into owner and name, or null.
 */
export function parseRepoInput(input: string): { owner: string; name: string } | null {
  const s = input.trim();
  const ssh = /^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i.exec(s);
  if (ssh) return parseRepoName(ssh[1], ssh[2]);
  const m = /^(?:https?:\/\/)?(?:www\.)?(?:github\.com|schemata\.co\.in)\/(?:r\/)?([^/\s?#]+)\/([^/\s?#]+)/i.exec(s) ?? /^([^/\s]+)\/([^/\s]+)$/.exec(s);
  return m ? parseRepoName(m[1], m[2]) : null;
}

/** Links to GitHub are always built here, from the repository and the analysed commit, never from model text. */
export function githubUrl(owner: string, name: string, sha?: string, path?: string, isDir = false): string {
  const base = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  if (!sha || !path) return base;
  const p = path.split("/").map(encodeURIComponent).join("/");
  return `${base}/${isDir ? "tree" : "blob"}/${sha}/${p}`;
}
