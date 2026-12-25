import { isReservedOwner, parseRepoName, repoPagePath } from "./names";

/** Only canonical, unpersonalised document navigations. Never share component streams or actions. */
export function publicRepoRequest(req: Request) {
  const { pathname, search } = new URL(req.url);
  if (
    req.method !== "GET" ||
    search ||
    !req.headers.get("accept")?.includes("text/html")
  )
    return null;
  if (
    [
      "cookie",
      "authorization",
      "rsc",
      "next-action",
      "next-router-prefetch",
      "next-router-state-tree",
      "next-url",
      "purpose",
    ].some((h) => req.headers.has(h))
  )
    return null;
  const [, a, b, c] = pathname.split("/");
  if (!a || !b) return null;
  const names =
    a === "r" && c
      ? parseRepoName(b, c)
      : !isReservedOwner(a) && parseRepoName(a, b);
  if (!names || repoPagePath(names.owner, names.name) !== pathname) return null;
  return names;
}
