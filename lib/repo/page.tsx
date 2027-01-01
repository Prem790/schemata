import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { RepoScreen } from "@/components/repo/RepoScreen";
import { pageAnalysis } from "./state";
import { dbEnabled } from "@/lib/db/pool";
import { currentUser } from "@/lib/session";
import { lookupAllowance } from "./allowance";
import { checkRepo } from "./check";
import { isReservedOwner, parseRepoName, repoPagePath } from "./names";
import { isIndexable } from "./state";

type Params = Promise<{ owner: string; repo: string }>;

/** One GitHub check per request, shared by the page and its metadata (and throttled to once in 10 minutes). */
const load = cache(async (owner: string, name: string) => checkRepo(owner, name, { mayAsk: lookupAllowance(new Request("http://localhost/", { headers: await headers() })) }));

function names(owner: string, repo: string, via: "root" | "r") {
  // Our own first segments (chat, login, admin...) are never an owner at /<owner>/<repo>.
  if (via === "root" && isReservedOwner(owner)) notFound();
  const parsed = parseRepoName(owner, repo);
  if (!parsed) notFound();
  if (!dbEnabled()) notFound();
  return parsed;
}

export async function repoPage(params: Params, via: "root" | "r") {
  const p = await params;
  const n = names(p.owner, p.repo, via);
  // "repo.git" → "repo"; /r/<owner>/<repo> for a normal owner → /<owner>/<repo>.
  if (n.name !== decodeURIComponent(p.repo) || (via === "r" && !isReservedOwner(n.owner))) redirect(repoPagePath(n.owner, n.name));
  const [user, check] = await Promise.all([currentUser(new Request("http://localhost/", { headers: await headers() })), load(n.owner, n.name)]);
  return <RepoScreen check={check} requested={{ ...n, via }} user={user} />;
}

/** Extra GitHub path parts (/owner/repo/tree/main/src, /owner/repo/blob/...) open the repository's page. */
export async function repoRedirect(params: Params, via: "root" | "r") {
  const p = await params;
  const n = names(p.owner, p.repo, via);
  redirect(repoPagePath(n.owner, n.name));
}

/**
 * Title, description, link preview and indexing. Only analysed repositories with 10+ stars may be indexed; every
 * other repository page is noindex (so spam repositories never get indexed pages on our domain).
 */
export async function repoMetadata(params: Params, via: "root" | "r"): Promise<Metadata> {
  const p = await params;
  const n = names(p.owner, p.repo, via);
  const check = await load(n.owner, n.name);
  if (!check.ok) return { title: `${n.owner}/${n.name}`, robots: { index: false, follow: false } };
  const repo = check.repo;
  const analysis = await pageAnalysis(repo.id, repo.latestSha);
  const title = `${repo.owner}/${repo.name}: architecture diagram`;
  const description = (analysis?.graph.summary ?? repo.description ?? `How ${repo.owner}/${repo.name} is built: its parts, how they connect and how it works.`).slice(0, 200);
  const url = repoPagePath(repo.owner, repo.name);
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: isIndexable(repo, !!analysis) ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: "website", title, description, url },
    twitter: { card: "summary_large_image", title, description },
  };
}
